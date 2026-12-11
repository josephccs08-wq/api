const GOBIZ_CONFIG = {
  version: '1.9.0',
  client_id: 'go-biz-web-new',
  app_version: 'platform-v3.131.0-93e290ae',
  token_endpoints: [
    'https://api.gobiz.co.id/goid/token',
    'https://api.gobiz.co.id/oauth/token',
    'https://gobiz.co.id/goid/token',
    'https://accounts.gojek.com/oauth2/token'
  ],
  history_endpoints: [
    'https://portal.gofoodmerchant.co.id/id/transactions',
    'https://portal.gofoodmerchant.co.id/api/v1/transactions',
    'https://portal.gofoodmerchant.co.id/api/transactions',
    'https://api.gobiz.co.id/gopay/merchant/v1/transactions',
    'https://api.gobiz.co.id/transactions',
    'https://api.gobiz.co.id/v1/transactions',
    'https://api.gobiz.co.id/v2/transactions',
    'https://api.gobiz.co.id/gofood/merchant/v1/transactions'
  ],
  default_date_range: 'this_week',
  default_rsc: 'Nf-M3sEPUGA4gpLy',
  timeout_ms: 15000
};

const REFRESH_METHODS = [
  { id: 'auto_all', label: 'Otomatis (Coba Semua Metode Berurutan)' },
  { id: 'json_goid_token_with_grant', label: 'JSON -> /goid/token (grant_type + client_id + refresh_token)' },
  { id: 'json_goid_token_minimal', label: 'JSON -> /goid/token (client_id + refresh_token)' },
  { id: 'json_goid_token_with_scope', label: 'JSON -> /goid/token (dengan scope: offline_access)' },
  { id: 'form_goid_token', label: 'Form URL-Encoded -> /goid/token' },
  { id: 'json_oauth_token', label: 'JSON -> /oauth/token' },
  { id: 'form_oauth_token', label: 'Form URL-Encoded -> /oauth/token' },
  { id: 'json_gobiz_web_goid_token', label: 'JSON -> gobiz.co.id/goid/token' },
  { id: 'form_gojek_accounts_oauth2', label: 'Form URL-Encoded -> accounts.gojek.com/oauth2/token' }
];

const HISTORY_METHODS = [
  { id: 'auto_all', label: 'Otomatis (Coba Semua Metode Berurutan)' },
  { id: 'portal_rsc_bearer_cookie', label: 'Portal GoFood RSC + Bearer + Cookie' },
  { id: 'portal_html_json_bearer_cookie', label: 'Portal GoFood HTML/JSON + Bearer + Cookie' },
  { id: 'portal_cookie_only_rsc', label: 'Portal GoFood RSC + Cookie Saja' },
  { id: 'portal_api_v1_transactions', label: 'Portal API /api/v1/transactions (Bearer + X-GoBiz-Token)' },
  { id: 'portal_api_transactions', label: 'Portal API /api/transactions (Bearer + X-GoBiz-Token)' },
  { id: 'gobiz_gopay_merchant_transactions', label: 'GET GoBiz /gopay/merchant/v1/transactions' },
  { id: 'gobiz_gopay_merchant_post_search', label: 'POST GoBiz /gopay/merchant/v1/transactions' },
  { id: 'api_gobiz_transactions_root', label: 'GET api.gobiz.co.id/transactions' },
  { id: 'api_gobiz_v1_transactions', label: 'GET api.gobiz.co.id/v1/transactions' },
  { id: 'api_gobiz_v2_transactions', label: 'GET api.gobiz.co.id/v2/transactions' },
  { id: 'api_gobiz_gofood_merchant_transactions', label: 'GET api.gobiz.co.id/gofood/merchant/v1/transactions' }
];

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

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const jsonStr = Buffer.from(b64 + pad, 'base64').toString('utf8');
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

async function refreshTokenMultiMethod({ refresh_token, client_id, cookie, method }) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cid = (client_id && String(client_id).trim()) || GOBIZ_CONFIG.client_id;
  const jwtClaims = decodeJwtPayload(cleanRefresh);
  const resolvedClientId = (jwtClaims && (jwtClaims.client_id || jwtClaims.azp)) || cid;
  const selectedMethod = (method && String(method).trim()) || 'auto_all';

  const baseHeaders = {
    'User-Agent': `Mozilla/5.0 (Linux; Android 13; SM-A105F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
    'X-App-Version': GOBIZ_CONFIG.app_version,
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/'
  };

  if (cookie && String(cookie).trim()) {
    baseHeaders['Cookie'] = String(cookie).trim();
  }

  const allAttempts = [
    {
      name: 'json_goid_token_with_grant',
      url: GOBIZ_CONFIG.token_endpoints[0],
      options: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json', 'Accept': 'application/json, */*' },
        body: JSON.stringify({
          client_id: resolvedClientId,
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
          client_id: resolvedClientId,
          refresh_token: cleanRefresh
        })
      }
    },
    {
      name: 'json_goid_token_with_scope',
      url: GOBIZ_CONFIG.token_endpoints[0],
      options: {
        method: 'POST',
        headers: { ...baseHeaders, 'Content-Type': 'application/json', 'Accept': 'application/json, */*' },
        body: JSON.stringify({
          client_id: resolvedClientId,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh,
          scope: 'offline_access'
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
          client_id: resolvedClientId,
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
          client_id: resolvedClientId,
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
          client_id: resolvedClientId,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        }).toString()
      }
    },
    {
      name: 'json_gobiz_web_goid_token',
      url: GOBIZ_CONFIG.token_endpoints[2],
      options: {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Origin': 'https://gobiz.co.id',
          'Referer': 'https://gobiz.co.id/',
          'Content-Type': 'application/json',
          'Accept': 'application/json, */*'
        },
        body: JSON.stringify({
          client_id: resolvedClientId,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        })
      }
    },
    {
      name: 'form_gojek_accounts_oauth2',
      url: GOBIZ_CONFIG.token_endpoints[3],
      options: {
        method: 'POST',
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, */*'
        },
        body: new URLSearchParams({
          client_id: resolvedClientId,
          grant_type: 'refresh_token',
          refresh_token: cleanRefresh
        }).toString()
      }
    }
  ];

  const attempts = selectedMethod === 'auto_all'
    ? allAttempts
    : allAttempts.filter((a) => a.name === selectedMethod);

  if (attempts.length === 0) {
    throw new Error(`Metode refresh tidak dikenal: ${selectedMethod}`);
  }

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
        selected_method: selectedMethod,
        method_used: att.name,
        http_status: res.status,
        client_id: resolvedClientId,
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
    selected_method: selectedMethod,
    http_status: lastLog.http_status || 400,
    client_id: resolvedClientId,
    access_token: null,
    refresh_token: cleanRefresh,
    token_hint: jwtClaims
      ? { exp: jwtClaims.exp || null, iat: jwtClaims.iat || null, sub: jwtClaims.sub || null }
      : 'bukan JWT atau terenkripsi',
    error: 'Metode refresh token yang dipilih belum mendapatkan access_token baru. Periksa detail attempts.',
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
          ('gross_amount' in item || 'merchant_share' in item || 'order_id' in item || 'transaction_id' in item || 'amount' in item || 'total_amount' in item || 'net_amount' in item)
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
      if (Array.isArray(node.data)) found.push(...node.data);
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
      const regexMatches = rawText.match(/\{[^{}]*"(?:gross_amount|merchant_share|transaction_id|order_id|net_amount|total_amount)"[^{}]*\}/g) || [];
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
    const id = item.order_id || item.transaction_id || item.id || item.reference_id || `trx_${i + 1}`;
    const gross_amount = toNum(item.gross_amount ?? item.total_amount ?? item.amount ?? 0);
    const merchant_share = toNum(item.merchant_share ?? item.net_amount ?? item.payout_amount ?? gross_amount);
    const timestamp = item.created_at || item.transaction_time || item.timestamp || item.date || item.updated_at || null;
    const status = item.status || item.transaction_status || 'UNKNOWN';
    const payment_method = item.payment_method || item.payment_type || item.channel || item.source || 'QRIS/GOBIZ';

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

function getDateRangeParams(range) {
  const now = new Date();
  const toIsoDate = (d) => d.toISOString().slice(0, 10);
  const end = toIsoDate(now);
  const startObj = new Date(now);
  if (range === 'yesterday') {
    startObj.setDate(now.getDate() - 1);
  } else if (range === 'last_7_days') {
    startObj.setDate(now.getDate() - 7);
  } else if (range === 'this_month') {
    startObj.setDate(1);
  } else if (range === 'this_week') {
    const day = now.getDay();
    const diff = day === 0 ? 6 : day - 1;
    startObj.setDate(now.getDate() - diff);
  }
  return {
    start_date: toIsoDate(startObj),
    end_date: end
  };
}

async function readTransactionHistoryMultiMethod({ access_token, date_range, _rsc, cookie, method }) {
  if (!access_token || typeof access_token !== 'string' || !access_token.trim()) {
    throw new Error('access_token wajib diisi untuk membaca history transaksi.');
  }

  const token = access_token.trim();
  const range = (date_range && String(date_range).trim()) || GOBIZ_CONFIG.default_date_range;
  const rsc = (_rsc && String(_rsc).trim()) || GOBIZ_CONFIG.default_rsc;
  const selectedMethod = (method && String(method).trim()) || 'auto_all';
  const { start_date, end_date } = getDateRangeParams(range);

  const buildCookie = (extra) => {
    const parts = [
      `go_biz_token=${token}`,
      `access_token=${token}`,
      `token=${token}`
    ];
    if (extra) parts.push(extra);
    if (cookie && String(cookie).trim()) {
      parts.push(String(cookie).trim().replace(/;+$/, ''));
    }
    return parts.join('; ');
  };

  const portalRscUrl = new URL(GOBIZ_CONFIG.history_endpoints[0]);
  portalRscUrl.searchParams.set('date_range', range);
  if (rsc) portalRscUrl.searchParams.set('_rsc', rsc);

  const portalPlainUrl = new URL(GOBIZ_CONFIG.history_endpoints[0]);
  portalPlainUrl.searchParams.set('date_range', range);

  const apiV1Url = new URL(GOBIZ_CONFIG.history_endpoints[1]);
  apiV1Url.searchParams.set('date_range', range);
  apiV1Url.searchParams.set('start_date', start_date);
  apiV1Url.searchParams.set('end_date', end_date);

  const apiPlainUrl = new URL(GOBIZ_CONFIG.history_endpoints[2]);
  apiPlainUrl.searchParams.set('date_range', range);
  apiPlainUrl.searchParams.set('start_date', start_date);
  apiPlainUrl.searchParams.set('end_date', end_date);

  const merchantTxUrl = new URL(GOBIZ_CONFIG.history_endpoints[3]);
  merchantTxUrl.searchParams.set('date_range', range);
  merchantTxUrl.searchParams.set('start_date', start_date);
  merchantTxUrl.searchParams.set('end_date', end_date);
  merchantTxUrl.searchParams.set('page', '1');
  merchantTxUrl.searchParams.set('limit', '50');

  const gobizTxUrl = new URL(GOBIZ_CONFIG.history_endpoints[4]);
  gobizTxUrl.searchParams.set('date_range', range);
  gobizTxUrl.searchParams.set('start_date', start_date);
  gobizTxUrl.searchParams.set('end_date', end_date);

  const gobizV1TxUrl = new URL(GOBIZ_CONFIG.history_endpoints[5]);
  gobizV1TxUrl.searchParams.set('date_range', range);
  gobizV1TxUrl.searchParams.set('start_date', start_date);
  gobizV1TxUrl.searchParams.set('end_date', end_date);

  const gobizV2TxUrl = new URL(GOBIZ_CONFIG.history_endpoints[6]);
  gobizV2TxUrl.searchParams.set('date_range', range);
  gobizV2TxUrl.searchParams.set('start_date', start_date);
  gobizV2TxUrl.searchParams.set('end_date', end_date);

  const gofoodMerchantTxUrl = new URL(GOBIZ_CONFIG.history_endpoints[7]);
  gofoodMerchantTxUrl.searchParams.set('date_range', range);
  gofoodMerchantTxUrl.searchParams.set('start_date', start_date);
  gofoodMerchantTxUrl.searchParams.set('end_date', end_date);

  const commonBrowserHeaders = {
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
    'X-App-Version': GOBIZ_CONFIG.app_version,
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/id/transactions'
  };

  const allStrategies = [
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
          'RSC': '1',
          'Next-Router-State-Tree': '%5B%22%22%2C%7B%22children%22%3A%5B%22(locale)%22%2C%7B%22children%22%3A%5B%22id%22%2C%7B%22children%22%3A%5B%22transactions%22%2C%7B%7D%5D%7D%5D%7D%5D%7D%2Cnull%2Cnull%2Ctrue%5D'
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
          'Cookie': buildCookie(),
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
          'X-GoBiz-Token': token,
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
          'X-GoBiz-Token': token,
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
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'gobiz_gopay_merchant_post_search',
      url: GOBIZ_CONFIG.history_endpoints[3],
      options: {
        method: 'POST',
        headers: {
          ...commonBrowserHeaders,
          'Content-Type': 'application/json',
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        },
        body: JSON.stringify({
          date_range: range,
          start_date,
          end_date,
          page: 1,
          limit: 50
        })
      }
    },
    {
      name: 'api_gobiz_transactions_root',
      url: gobizTxUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'api_gobiz_v1_transactions',
      url: gobizV1TxUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'api_gobiz_v2_transactions',
      url: gobizV2TxUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        }
      }
    },
    {
      name: 'api_gobiz_gofood_merchant_transactions',
      url: gofoodMerchantTxUrl.toString(),
      options: {
        method: 'GET',
        headers: {
          ...commonBrowserHeaders,
          'Accept': 'application/json, */*',
          'Authorization': `Bearer ${token}`,
          'X-GoBiz-Token': token,
          'Cookie': buildCookie()
        }
      }
    }
  ];

  const strategies = selectedMethod === 'auto_all'
    ? allStrategies
    : allStrategies.filter((s) => s.name === selectedMethod);

  if (strategies.length === 0) {
    throw new Error(`Metode history tidak dikenal: ${selectedMethod}`);
  }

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
        selected_method: selectedMethod,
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
    selected_method: selectedMethod,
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
    error: 'Tidak ada transaksi terambil dari metode yang dipilih. Jika status 401/403 atau halaman login, coba metode lain atau sertakan cookie sesi.',
    attempts: attemptLogs
  };
}

module.exports = {
  GOBIZ_CONFIG,
  REFRESH_METHODS,
  HISTORY_METHODS,
  refreshTokenMultiMethod,
  readTransactionHistoryMultiMethod
};
