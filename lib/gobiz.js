const GOBIZ_CONFIG = {
  version: '1.7.0',
  client_id: 'go-biz-web-new',
  app_version: 'platform-v3.131.0-93e290ae',
  token_endpoints: [
    'https://api.gobiz.co.id/goid/token',
    'https://api.gobiz.co.id/oauth/token'
  ],
  history_endpoints: [
    'https://portal.gofoodmerchant.co.id/id/transactions',
    'https://portal.gofoodmerchant.co.id/api/v1/transactions',
    'https://portal.gofoodmerchant.co.id/api/transactions',
    'https://api.gobiz.co.id/gopay/merchant/v1/transactions'
  ],
  default_date_range: 'this_week',
  default_rsc: 'Nf-M3sEPUGA4gpLy',
  timeout_ms: 15000
};

async function safeFetch(url, options = {}, timeoutMs = GOBIZ_CONFIG.timeout_ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      url,
      headers: Object.fromEntries(res.headers.entries()),
      text,
      json
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      headers: {},
      text: '',
      json: null,
      error: err.name === 'AbortError' ? `Timeout ${timeoutMs}ms` : err.message
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractTokensFromPayload(obj) {
  if (!obj || typeof obj !== 'object') return { access_token: null, refresh_token: null };
  const d = obj.data && typeof obj.data === 'object' ? obj.data : obj;
  const access_token =
    d.access_token ||
    d.id_token ||
    d.token ||
    obj.access_token ||
    obj.token ||
    null;
  const refresh_token =
    d.refresh_token ||
    obj.refresh_token ||
    null;
  return { access_token, refresh_token };
}

/**
 * Mencoba berbagai metode & variasi payload/endpoint untuk refresh token:
 * 1) JSON grant_type=refresh_token ke /goid/token
 * 2) JSON tanpa grant_type eksplisit ke /goid/token
 * 3) Form-urlencoded application/x-www-form-urlencoded ke /goid/token
 * 4) Alternatif endpoint /oauth/token (JSON & form-urlencoded)
 */
async function refreshTokenMultiMethod({ refresh_token, client_id }) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cid = (client_id && String(client_id).trim()) || GOBIZ_CONFIG.client_id;

  const baseHeaders = {
    'User-Agent': `Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
    'X-App-Version': GOBIZ_CONFIG.app_version,
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/'
  };

  const attempts = [
    {
      name: 'json_goid_token_with_grant',
      url: GOBIZ_CONFIG.token_endpoints[0],
      options: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json', 'Accept': 'application/json, */*' },
        body: JSON.stringify({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        })
      }
    },
    {
      name: 'json_goid_token_minimal',
      url: GOBIZ_CONFIG.token_endpoints[0],
      options: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json', 'Accept': 'application/json, */*' },
        body: JSON.stringify({
          client_id: cid,
          refresh_token: cleanRefresh
        })
      }
    },
    {
      name: 'form_goid_token',
      url: GOBIZ_CONFIG.token_endpoints[0],
      options: {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, */*'
        },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        }).toString()
      }
    },
    {
      name: 'json_oauth_token',
      url: GOBIZ_CONFIG.token_endpoints[1],
      options: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json', 'Accept': 'application/json, */*' },
        body: JSON.stringify({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        })
      }
    },
    {
      name: 'form_oauth_token',
      url: GOBIZ_CONFIG.token_endpoints[1],
      options: {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, */*'
        },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        }).toString()
      }
    }
  ];

  const logs = [];

  for (const att of attempts) {
    const res = await safeFetch(att.url, att.options);
    const extracted = extractTokensFromPayload(res.json);

    logs.push({
      method: att.name,
      url: att.url,
      http_status: res.status,
      ok: res.ok,
      has_access_token: Boolean(extracted.access_token),
      error: res.error || null,
      response_preview: res.json || (res.text ? res.text.slice(0, 300) : null)
    });

    if (res.ok && extracted.access_token) {
      return {
        success: true,
        method_used: att.name,
        http_status: res.status,
        client_id: cid,
        access_token: extracted.access_token,
        refresh_token: extracted.refresh_token || cleanRefresh,
        raw: res.json || res.text,
        attempts: logs
      };
    }
  }

  const lastLog = logs[logs.length - 1] || {};
  return {
    success: false,
    http_status: lastLog.http_status || 400,
    client_id: cid,
    access_token: null,
    refresh_token: cleanRefresh,
    error: 'Semua metode refresh token gagal mendapatkan access_token baru. Periksa detail attempts.',
    attempts: logs
  };
}

function toNum(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^\d.-]/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function extractTransactions(rawText, parsedJson) {
  const found = [];

  const scan = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (
          item &&
          typeof item === 'object' &&
          ('gross_amount' in item || 'merchant_share' in item || 'order_id' in item || 'transaction_id' in item || 'amount' in item)
        ) {
          found.push(item);
        } else {
          scan(item);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      if (Array.isArray(node.transactions)) found.push(...node.transactions);
      if (Array.isArray(node.items)) found.push(...node.items);
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') scan(val);
      }
    }
  };

  if (parsedJson) scan(parsedJson);

  if (found.length === 0 && typeof rawText === 'string' && rawText.trim()) {
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const after = line.slice(idx + 1).trim();
        if (after.startsWith('{') || after.startsWith('[')) {
          try {
            scan(JSON.parse(after));
          } catch {
            // abaikan non-JSON
          }
        }
      }
    }

    if (found.length === 0) {
      const regexMatches = rawText.match(/\{[^{}]*"(?:gross_amount|merchant_share|transaction_id|order_id)"[^{}]*\}/g) || [];
      for (const m of regexMatches) {
        try {
          found.push(JSON.parse(m));
        } catch {
          // lewati
        }
      }
    }
  }

  const seen = new Set();
  const transactions = [];
  for (let i = 0; i < found.length; i++) {
    const item = found[i];
    const id = item.order_id || item.transaction_id || item.id || `trx_${i + 1}`;
    const gross_amount = toNum(item.gross_amount ?? item.total_amount ?? item.amount ?? 0);
    const merchant_share = toNum(item.merchant_share ?? item.net_amount ?? item.payout_amount ?? gross_amount);
    const timestamp = item.created_at || item.transaction_time || item.timestamp || item.date || null;
    const status = item.status || item.transaction_status || 'UNKNOWN';
    const payment_method = item.payment_method || item.payment_type || item.channel || 'QRIS/GOBIZ';

    const key = `${id}|${timestamp || ''}|${gross_amount}`;
    if (!seen.has(key)) {
      seen.add(key);
      transactions.push({
        id,
        timestamp,
        payment_method,
        status,
        gross_amount,
        merchant_share
      });
    }
  }

  return {
    transactions,
    summary: {
      total_transactions: transactions.length,
      total_gross_amount: transactions.reduce((s, t) => s + t.gross_amount, 0),
      total_merchant_share: transactions.reduce((s, t) => s + t.merchant_share, 0),
      currency: 'IDR'
    }
  };
}

/**
 * Mencoba berbagai metode/header/endpoint untuk membaca history transaksi
 * menggunakan access_token (prioritas utama https://portal.gofoodmerchant.co.id/id/transactions).
 */
async function readTransactionHistoryMultiMethod({ access_token, date_range, _rsc, cookie }) {
  if (!access_token || typeof access_token !== 'string' || !access_token.trim()) {
    throw new Error('access_token wajib diisi untuk membaca history transaksi.');
  }

  const token = access_token.trim();
  const range = (date_range && String(date_range).trim()) || GOBIZ_CONFIG.default_date_range;
  const rsc = (_rsc && String(_rsc).trim()) || GOBIZ_CONFIG.default_rsc;

  const buildCookie = (extra) => {
    const arr = [`go_biz_token=${token}`];
    if (extra) arr.push(extra);
    if (cookie && String(cookie).trim()) arr.push(String(cookie).trim().replace(/;+$/, ''));
    return arr.join('; ');
  };

  const portalRscUrl = new URL(GOBIZ_CONFIG.history_endpoints[0]);
  portalRscUrl.searchParams.set('date_range', range);
  if (rsc) portalRscUrl.searchParams.set('_rsc', rsc);

  const portalPlainUrl = new URL(GOBIZ_CONFIG.history_endpoints[0]);
  portalPlainUrl.searchParams.set('date_range', range);

  const apiV1Url = new URL(GOBIZ_CONFIG.history_endpoints[1]);
  apiV1Url.searchParams.set('date_range', range);

  const apiPlainUrl = new URL(GOBIZ_CONFIG.history_endpoints[2]);
  apiPlainUrl.searchParams.set('date_range', range);

  const merchantTxUrl = new URL(GOBIZ_CONFIG.history_endpoints[3]);
  merchantTxUrl.searchParams.set('date_range', range);

  const commonBrowserHeaders = {
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
    'X-App-Version': GOBIZ_CONFIG.app_version,
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/id/transactions'
  };

  const strategies = [
    {
      name: 'portal_rsc_bearer_cookie',
      url: portalRscUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'text/x-component, application/json, text/plain, */*',
          'Authorization': `Bearer ${token}`,
          'Cookie': buildCookie(),
          'RSC': '1'
        }
      }
    },
    {
      name: 'portal_html_json_bearer_cookie',
      url: portalPlainUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, text/html, */*',
          'Authorization': `Bearer ${token}`,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'portal_cookie_only_rsc',
      url: portalRscUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'text/x-component, application/json, */*',
          'Cookie': buildCookie(`access_token=${token}`),
          'RSC': '1'
        }
      }
    },
    {
      name: 'portal_api_v1_transactions',
      url: apiV1Url.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'portal_api_transactions',
      url: apiPlainUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'gobiz_gopay_merchant_transactions',
      url: merchantTxUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'Cookie': buildCookie()
        }
      }
    }
  ];

  const attemptLogs = [];

  for (const st of strategies) {
    const res = await safeFetch(st.url, st.options);
    const parsed = extractTransactions(res.text, res.json);

    attemptLogs.push({
      method: st.name,
      url: st.url,
      http_status: res.status,
      ok: res.ok,
      transactions_found: parsed.transactions.length,
      error: res.error || null,
      snippet: res.json ? JSON.stringify(res.json).slice(0, 250) : (res.text ? res.text.slice(0, 250) : null)
    });

    if (res.ok && parsed.transactions.length > 0) {
      return {
        success: true,
        method_used: st.name,
        http_status: res.status,
        portal_url: st.url,
        date_range: range,
        transactions: parsed.transactions,
        summary: parsed.summary,
        attempts: attemptLogs
      };
    }
  }

  const primary = attemptLogs[0] || {};
  return {
    success: false,
    method_used: 'none_with_transactions',
    http_status: primary.http_status || 401,
    portal_url: portalRscUrl.toString(),
    date_range: range,
    transactions: [],
    summary: {
      total_transactions: 0,
      total_gross_amount: 0,
      total_merchant_share: 0,
      currency: 'IDR'
    },
    error: 'Tidak ada transaksi terambil dari berbagai metode. Jika status 401/403 atau halaman login, token mungkin butuh cookie sesi browser atau sudah kedaluwarsa.',
    attempts: attemptLogs
  };
}

module.exports = {
  GOBIZ_CONFIG,
  refreshTokenMultiMethod,
  readTransactionHistoryMultiMethod
};
