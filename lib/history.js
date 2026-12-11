const crypto = require('crypto');
const {
  DEFAULT_APP_VERSION,
  buildGobizHeaders,
  rawRequest
} = require('./token');

function normalizeToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return '';
  return accessToken.trim().replace(/^Bearer\s+/i, '');
}

function buildQuerySuffix({ limit = 20, page = 1, dateFrom = '', dateTo = '' }) {
  const qs = new URLSearchParams();
  if (limit) qs.set('limit', String(limit));
  if (page) qs.set('page', String(page));
  if (dateFrom) qs.set('from', String(dateFrom));
  if (dateTo) qs.set('to', String(dateTo));
  const str = qs.toString();
  return str ? `?${str}` : '';
}

function buildHistoryMethods({
  merchantId = '',
  limit = 20,
  page = 1,
  dateFrom = '',
  dateTo = '',
  endpointOverride = '',
  httpMethodOverride = 'auto',
  payloadOverride = null
}) {
  const numLimit = Number(limit) || 20;
  const numPage = Number(page) || 1;
  const suffix = buildQuerySuffix({ limit: numLimit, page: numPage, dateFrom, dateTo });
  const cleanMerchant = merchantId ? String(merchantId).trim() : '';

  const methods = [
    {
      id: 'tx_search_post_v1',
      short_name: 'POST /api/v1/transactions/search',
      label: '1. POST /api/v1/transactions/search (Body JSON filter)',
      http_method: 'POST',
      url: 'https://api.gobiz.co.id/api/v1/transactions/search',
      payload: {
        limit: numLimit,
        page: numPage,
        ...(cleanMerchant ? { merchant_id: cleanMerchant } : {}),
        ...(dateFrom || dateTo ? { date_range: { from: dateFrom || undefined, to: dateTo || undefined } } : {})
      }
    },
    {
      id: 'tx_list_get_v1',
      short_name: 'GET /api/v1/transactions',
      label: '2. GET /api/v1/transactions (Query limit/page/from/to)',
      http_method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/transactions${suffix}`,
      payload: null
    },
    {
      id: 'qris_tx_get_v1',
      short_name: 'GET /api/v1/qris/transactions',
      label: '3. GET /api/v1/qris/transactions (Riwayat QRIS)',
      http_method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/qris/transactions${suffix}`,
      payload: null
    },
    {
      id: 'qris_tx_search_post_v1',
      short_name: 'POST /api/v1/qris/transactions/search',
      label: '4. POST /api/v1/qris/transactions/search (Pencarian QRIS JSON)',
      http_method: 'POST',
      url: 'https://api.gobiz.co.id/api/v1/qris/transactions/search',
      payload: {
        limit: numLimit,
        page: numPage,
        ...(cleanMerchant ? { merchant_id: cleanMerchant } : {}),
        ...(dateFrom || dateTo ? { from: dateFrom || undefined, to: dateTo || undefined } : {})
      }
    },
    {
      id: 'settlements_get_v1',
      short_name: 'GET /api/v1/settlements',
      label: '5. GET /api/v1/settlements (Riwayat Pencairan / Settlement)',
      http_method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/settlements${suffix}`,
      payload: null
    },
    {
      id: 'merchant_by_id_tx_get',
      short_name: cleanMerchant
        ? `GET /api/v1/merchants/${cleanMerchant}/transactions`
        : 'GET /api/v1/merchants/{merchant_id}/transactions',
      label: cleanMerchant
        ? `6. GET /api/v1/merchants/${cleanMerchant}/transactions (Per Merchant ID)`
        : '6. GET /api/v1/merchants/{merchant_id}/transactions (Butuh Merchant ID)',
      http_method: 'GET',
      url: cleanMerchant
        ? `https://api.gobiz.co.id/api/v1/merchants/${encodeURIComponent(cleanMerchant)}/transactions${suffix}`
        : `https://api.gobiz.co.id/api/v1/merchants/default/transactions${suffix}`,
      payload: null,
      requires_merchant_id: true
    },
    {
      id: 'merchants_session_get_v1',
      short_name: 'GET /api/v1/merchants (Profil & Merchant ID)',
      label: '7. GET /api/v1/merchants (Cek Sesi Token & Daftar Merchant ID)',
      http_method: 'GET',
      url: 'https://api.gobiz.co.id/api/v1/merchants',
      payload: null
    }
  ];

  if (endpointOverride && String(endpointOverride).trim()) {
    const targetUrl = String(endpointOverride).trim();
    const chosenMethod = (httpMethodOverride && httpMethodOverride !== 'auto')
      ? String(httpMethodOverride).toUpperCase()
      : (payloadOverride ? 'POST' : 'GET');
    methods.unshift({
      id: 'custom_endpoint_method',
      short_name: `Custom ${chosenMethod} ${targetUrl}`,
      label: `0. [Kustom] ${chosenMethod} ${targetUrl}`,
      http_method: chosenMethod,
      url: targetUrl,
      payload: chosenMethod === 'GET' || chosenMethod === 'HEAD'
        ? null
        : (payloadOverride || { limit: numLimit, page: numPage })
    });
  }

  return methods;
}

const HISTORY_METHOD_CATALOG = buildHistoryMethods({}).map((m) => ({
  id: m.id,
  short_name: m.short_name,
  label: m.label,
  http_method: m.http_method,
  url: m.url
}));

function extractTransactionsList(jsonBody) {
  if (!jsonBody || typeof jsonBody !== 'object') return null;
  if (Array.isArray(jsonBody)) return jsonBody;
  if (Array.isArray(jsonBody.data)) return jsonBody.data;
  if (jsonBody.data && Array.isArray(jsonBody.data.transactions)) return jsonBody.data.transactions;
  if (jsonBody.data && Array.isArray(jsonBody.data.items)) return jsonBody.data.items;
  if (jsonBody.data && Array.isArray(jsonBody.data.records)) return jsonBody.data.records;
  if (Array.isArray(jsonBody.transactions)) return jsonBody.transactions;
  if (Array.isArray(jsonBody.items)) return jsonBody.items;
  return null;
}

function evaluateHistorySuccess(res, txList, methodObj) {
  if (!res.ok) return false;
  if (Array.isArray(txList)) return true;
  if (methodObj.id === 'merchants_session_get_v1') return Boolean(res.json);
  if (res.json && typeof res.json === 'object' && !Array.isArray(res.json)) {
    return Object.keys(res.json).length > 0;
  }
  return false;
}

async function checkTransactionHistory({
  access_token,
  app_version = DEFAULT_APP_VERSION,
  method = 'compare_all',
  stop_on_first_success = false,
  endpoint_override = '',
  http_method = 'auto',
  payload_override = null,
  merchant_id = '',
  limit = 20,
  page = 1,
  date_from = '',
  date_to = ''
}) {
  const cleanToken = normalizeToken(access_token);
  if (!cleanToken) {
    throw new Error('access_token wajib diisi untuk mengecek riwayat transaksi.');
  }

  const appVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const selectedMethod = (method && String(method).trim()) || 'compare_all';
  const cleanMerchant = merchant_id ? String(merchant_id).trim() : '';

  const allMethods = buildHistoryMethods({
    merchantId: cleanMerchant,
    limit,
    page,
    dateFrom: date_from,
    dateTo: date_to,
    endpointOverride: endpoint_override,
    httpMethodOverride: http_method,
    payloadOverride: payload_override
  });

  const isMulti = selectedMethod === 'auto_all' || selectedMethod === 'compare_all';
  let targetMethods = [];

  if (endpoint_override && String(endpoint_override).trim() && selectedMethod !== 'compare_all' && selectedMethod !== 'auto_all') {
    targetMethods = allMethods.filter((m) => m.id === 'custom_endpoint_method');
  } else if (isMulti) {
    targetMethods = allMethods.filter((m) => !(m.requires_merchant_id && !cleanMerchant));
  } else {
    targetMethods = allMethods.filter((m) => m.id === selectedMethod);
  }

  if (targetMethods.length === 0) {
    throw new Error(`Metode history tidak dikenal: ${selectedMethod}`);
  }

  const attempts = [];
  const successfulMethods = [];
  const failedMethods = [];
  let winner = null;

  for (let i = 0; i < targetMethods.length; i++) {
    const m = targetMethods[i];
    const uniqueId = crypto.randomUUID();
    const headers = buildGobizHeaders({
      appVersion: appVer,
      uniqueId,
      accessToken: cleanToken
    });

    const opts = {
      method: m.http_method,
      headers
    };
    if (m.http_method !== 'GET' && m.http_method !== 'HEAD' && m.payload != null) {
      opts.body = typeof m.payload === 'string' ? m.payload : JSON.stringify(m.payload);
    }

    const startedAt = Date.now();
    const res = await rawRequest(m.url, opts);
    const durationMs = Date.now() - startedAt;
    const txList = extractTransactionsList(res.json);
    const isSuccess = evaluateHistorySuccess(res, txList, m);

    const logItem = {
      step: i + 1,
      id: m.id,
      short_name: m.short_name,
      label: m.label,
      http_method: m.http_method,
      url: m.url,
      status: isSuccess ? 'BERHASIL' : 'GAGAL',
      http_status: res.status,
      duration_ms: durationMs,
      ok: res.ok,
      has_transactions_array: Array.isArray(txList),
      transactions_count: Array.isArray(txList) ? txList.length : null,
      error: res.error || (!res.ok && res.json && (res.json.message || res.json.error)) || null,
      payload_sent: m.payload || null,
      extracted_transactions: Array.isArray(txList) ? txList : null,
      response_body: res.json !== null ? res.json : (res.text ? res.text.slice(0, 1000) : null)
    };

    attempts.push(logItem);

    if (isSuccess) {
      successfulMethods.push({
        step: i + 1,
        id: m.id,
        short_name: m.short_name,
        label: m.label,
        http_method: m.http_method,
        url: m.url,
        http_status: res.status,
        duration_ms: durationMs,
        transactions_count: Array.isArray(txList) ? txList.length : null,
        transactions: Array.isArray(txList) ? txList : null
      });

      if (!winner || (Array.isArray(txList) && !Array.isArray(winner.transactions))) {
        winner = {
          logItem,
          transactions: Array.isArray(txList) ? txList : [],
          raw: res.json !== null ? res.json : res.text
        };
      }

      if (stop_on_first_success && selectedMethod === 'auto_all') {
        break;
      }
    } else {
      failedMethods.push({
        step: i + 1,
        id: m.id,
        short_name: m.short_name,
        http_method: m.http_method,
        url: m.url,
        http_status: res.status,
        duration_ms: durationMs,
        reason: logItem.error || `HTTP ${res.status}`
      });
    }
  }

  const summary = {
    total_tested: attempts.length,
    total_success: successfulMethods.length,
    total_failed: failedMethods.length,
    winning_method_id: winner ? winner.logItem.id : null,
    winning_method_name: winner ? winner.logItem.short_name : null,
    winning_endpoint: winner ? winner.logItem.url : null
  };

  return {
    success: Boolean(winner),
    selected_method: selectedMethod,
    method_used: winner ? winner.logItem.id : null,
    method_name: winner ? winner.logItem.short_name : null,
    endpoint_used: winner ? winner.logItem.url : null,
    http_status: winner ? winner.logItem.http_status : (attempts[0] ? attempts[0].http_status : 400),
    transactions_count: winner ? winner.transactions.length : 0,
    transactions: winner ? winner.transactions : [],
    summary,
    successful_methods: successfulMethods,
    failed_methods: failedMethods,
    raw_response: winner ? winner.raw : null,
    attempts
  };
}

module.exports = {
  HISTORY_METHOD_CATALOG,
  checkTransactionHistory
};
