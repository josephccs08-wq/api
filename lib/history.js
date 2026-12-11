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

function buildTransactionCandidates({ merchantId = '', limit = 20, page = 1, dateFrom = '', dateTo = '' }) {
  const qs = new URLSearchParams();
  if (limit) qs.set('limit', String(limit));
  if (page) qs.set('page', String(page));
  if (dateFrom) qs.set('from', String(dateFrom));
  if (dateTo) qs.set('to', String(dateTo));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  const baseCandidates = [
    {
      id: 'gobiz_transactions_search_post',
      short_name: 'POST /api/v1/transactions/search',
      method: 'POST',
      url: 'https://api.gobiz.co.id/api/v1/transactions/search',
      body: JSON.stringify({
        limit: Number(limit) || 20,
        page: Number(page) || 1,
        ...(merchantId ? { merchant_id: merchantId } : {}),
        ...(dateFrom || dateTo ? { date_range: { from: dateFrom || undefined, to: dateTo || undefined } } : {})
      })
    },
    {
      id: 'gobiz_transactions_get',
      short_name: 'GET /api/v1/transactions',
      method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/transactions${suffix}`,
      body: null
    },
    {
      id: 'gobiz_qris_transactions_get',
      short_name: 'GET /api/v1/qris/transactions',
      method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/qris/transactions${suffix}`,
      body: null
    },
    {
      id: 'gobiz_settlements_get',
      short_name: 'GET /api/v1/settlements',
      method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/settlements${suffix}`,
      body: null
    },
    {
      id: 'gobiz_merchant_profile_get',
      short_name: 'GET /api/v1/merchants (Cek Sesi & Merchant)',
      method: 'GET',
      url: 'https://api.gobiz.co.id/api/v1/merchants',
      body: null
    }
  ];

  if (merchantId) {
    baseCandidates.splice(1, 0, {
      id: 'gobiz_merchant_transactions_get',
      short_name: `GET /api/v1/merchants/${merchantId}/transactions`,
      method: 'GET',
      url: `https://api.gobiz.co.id/api/v1/merchants/${encodeURIComponent(merchantId)}/transactions${suffix}`,
      body: null
    });
  }

  return baseCandidates;
}

function extractTransactionsList(jsonBody) {
  if (!jsonBody || typeof jsonBody !== 'object') return null;
  if (Array.isArray(jsonBody)) return jsonBody;
  if (Array.isArray(jsonBody.data)) return jsonBody.data;
  if (jsonBody.data && Array.isArray(jsonBody.data.transactions)) return jsonBody.data.transactions;
  if (jsonBody.data && Array.isArray(jsonBody.data.items)) return jsonBody.data.items;
  if (Array.isArray(jsonBody.transactions)) return jsonBody.transactions;
  if (Array.isArray(jsonBody.items)) return jsonBody.items;
  return null;
}

async function checkTransactionHistory({
  access_token,
  app_version = DEFAULT_APP_VERSION,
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
  const uniqueId = crypto.randomUUID();
  const headers = buildGobizHeaders({
    appVersion: appVer,
    uniqueId,
    accessToken: cleanToken
  });

  // Jika user menentukan endpoint spesifik secara langsung
  if (endpoint_override && String(endpoint_override).trim()) {
    const targetUrl = String(endpoint_override).trim();
    const chosenMethod = (http_method && http_method !== 'auto')
      ? String(http_method).toUpperCase()
      : (payload_override ? 'POST' : 'GET');

    const startedAt = Date.now();
    const options = {
      method: chosenMethod,
      headers
    };
    if (chosenMethod !== 'GET' && chosenMethod !== 'HEAD') {
      options.body = typeof payload_override === 'string'
        ? payload_override
        : JSON.stringify(payload_override || { limit: Number(limit) || 20, page: Number(page) || 1 });
    }

    const res = await rawRequest(targetUrl, options);
    const durationMs = Date.now() - startedAt;
    const txList = extractTransactionsList(res.json);

    return {
      success: res.ok,
      mode: 'custom_endpoint',
      endpoint_used: targetUrl,
      http_method: chosenMethod,
      http_status: res.status,
      duration_ms: durationMs,
      transactions_count: Array.isArray(txList) ? txList.length : null,
      transactions: txList,
      raw_response: res.json !== null ? res.json : res.text
    };
  }

  // Mode eksplorasi / pencarian endpoint riwayat transaksi menggunakan Bearer access_token
  const candidates = buildTransactionCandidates({
    merchantId: merchant_id ? String(merchant_id).trim() : '',
    limit,
    page,
    dateFrom: date_from,
    dateTo: date_to
  });

  const attempts = [];
  let matched = null;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const startedAt = Date.now();
    const opts = {
      method: c.method,
      headers
    };
    if (c.body) opts.body = c.body;

    const res = await rawRequest(c.url, opts);
    const durationMs = Date.now() - startedAt;
    const txList = extractTransactionsList(res.json);
    const hasTransactions = Array.isArray(txList);

    const logItem = {
      step: i + 1,
      id: c.id,
      short_name: c.short_name,
      method: c.method,
      url: c.url,
      http_status: res.status,
      duration_ms: durationMs,
      ok: res.ok,
      has_transactions_array: hasTransactions,
      transactions_count: hasTransactions ? txList.length : null,
      error: res.error || (!res.ok && res.json && (res.json.message || res.json.error)) || null,
      response_body: res.json !== null ? res.json : (res.text ? res.text.slice(0, 1000) : null)
    };

    attempts.push(logItem);

    if (res.ok && !matched && (hasTransactions || !c.id.includes('merchant_profile'))) {
      matched = {
        logItem,
        transactions: txList || [],
        raw: res.json !== null ? res.json : res.text
      };
    }
  }

  return {
    success: Boolean(matched),
    mode: 'auto_probe_transactions',
    endpoint_used: matched ? matched.logItem.url : null,
    http_status: matched ? matched.logItem.http_status : (attempts[0] ? attempts[0].http_status : 400),
    transactions_count: matched ? matched.transactions.length : 0,
    transactions: matched ? matched.transactions : [],
    raw_response: matched ? matched.raw : null,
    attempts
  };
}

module.exports = {
  checkTransactionHistory
};
