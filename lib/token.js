const crypto = require('crypto');

const DEFAULT_CLIENT_ID = 'go-biz-web-new';
const DEFAULT_APP_VERSION = 'platform-v3.131.0-93e290ae';
const DEFAULT_ENDPOINT = 'https://api.gobiz.co.id/goid/token';
const SAVED_WINNING_METHOD = 'gobiz_wrapped_data_goid_token';
const TIMEOUT_MS = 15000;

const OAUTH2_TOKEN_ENDPOINTS = {
  sandbox: 'https://integration-goauth.gojekapi.com/oauth2/token',
  production: 'https://accounts.go-jek.com/oauth2/token'
};

function extractTokenInfo(obj) {
  if (!obj || typeof obj !== 'object') {
    return { access_token: null, refresh_token: null, expires_in: null, token_type: null, scope: null };
  }
  const d = obj.data && typeof obj.data === 'object' ? obj.data : obj;
  const access_token =
    d.access_token ||
    d.id_token ||
    d.token ||
    obj.access_token ||
    obj.id_token ||
    obj.token ||
    null;
  const refresh_token =
    d.refresh_token ||
    obj.refresh_token ||
    null;
  const expires_in =
    d.expires_in ||
    d.expires ||
    obj.expires_in ||
    null;
  const token_type =
    d.token_type ||
    obj.token_type ||
    null;
  const scope =
    d.scope ||
    obj.scope ||
    null;

  return { access_token, refresh_token, expires_in, token_type, scope };
}

function buildGobizHeaders({ appVersion, uniqueId, accessToken = null }) {
  return {
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'id',
    'Authentication-Type': 'go-id',
    'Authorization': accessToken ? `Bearer ${accessToken}` : 'Bearer',
    'Content-Type': 'application/json',
    'Gojek-Country-Code': 'ID',
    'Gojek-Timezone': 'Asia/Jakarta',
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'X-AppVersion': appVersion,
    'X-PhoneMake': 'Android 10',
    'X-PhoneModel': 'K',
    'X-Platform': 'Web',
    'X-User-Locale': 'id-ID',
    'X-User-Type': 'merchant',
    'x-DeviceOS': 'Web',
    'x-appId': 'go-biz-web-dashboard',
    'x-uniqueid': uniqueId
  };
}

function buildTokenAttempts({ refresh_token, client_id, app_version }) {
  const rt = refresh_token.trim();
  const cid = client_id.trim();
  const appVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const uniqueId = crypto.randomUUID();
  const headers = buildGobizHeaders({ appVersion: appVer, uniqueId });

  const candidates = [
    {
      id: SAVED_WINNING_METHOD,
      short_name: 'Wrapped data.refresh_token (/goid/token) [Tersimpan Berhasil]',
      label: '1. [Tersimpan Berhasil] POST /goid/token payload { client_id, grant_type: "refresh_token", data: { refresh_token } }',
      url: DEFAULT_ENDPOINT,
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        data: { refresh_token: rt }
      },
      headers
    },
    {
      id: 'gobiz_flat_json_goid_token',
      short_name: 'Flat JSON (/goid/token)',
      label: '2. POST /goid/token payload flat { client_id, grant_type: "refresh_token", refresh_token }',
      url: DEFAULT_ENDPOINT,
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        refresh_token: rt
      },
      headers
    },
    {
      id: 'gobiz_wrapped_data_oauth_token',
      short_name: 'Wrapped data.refresh_token (/oauth/token)',
      label: '3. POST /oauth/token payload { client_id, grant_type: "refresh_token", data: { refresh_token } }',
      url: 'https://api.gobiz.co.id/oauth/token',
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        data: { refresh_token: rt }
      },
      headers
    }
  ];

  return candidates.map((c) => ({
    id: c.id,
    short_name: c.short_name,
    label: c.label,
    url: c.url,
    payload_sent: c.payload,
    headers_sent: c.headers,
    options: {
      method: 'POST',
      headers: c.headers,
      body: JSON.stringify(c.payload)
    }
  }));
}

async function rawRequest(url, options = {}, timeoutMs = TIMEOUT_MS) {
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

const TOKEN_METHOD_CATALOG = buildTokenAttempts({
  refresh_token: 'SAMPLE_REFRESH_TOKEN',
  client_id: DEFAULT_CLIENT_ID,
  app_version: DEFAULT_APP_VERSION
}).map((a) => ({
  id: a.id,
  short_name: a.short_name,
  label: a.label,
  url: a.url
}));

/**
 * OAuth2 Client Credentials resmi GoBiz Payment Integration:
 * go_auth_client_credentials(payment:transaction:write)
 * Sandbox: https://integration-goauth.gojekapi.com/oauth2/token
 * Production: https://accounts.go-jek.com/oauth2/token
 */
async function fetchClientCredentialsToken({
  client_id,
  client_secret,
  environment = 'sandbox',
  scope = 'payment:transaction:write payment:transaction:read',
  token_url = ''
}) {
  const cleanClientId = client_id ? String(client_id).trim() : '';
  const cleanSecret = client_secret ? String(client_secret).trim() : '';
  if (!cleanClientId) throw new Error('client_id mitra integrasi wajib diisi.');
  if (!cleanSecret) throw new Error('client_secret mitra integrasi wajib diisi.');

  const envKey = String(environment || 'sandbox').toLowerCase().trim() === 'production' ? 'production' : 'sandbox';
  const targetUrl = (token_url && String(token_url).trim()) || OAUTH2_TOKEN_ENDPOINTS[envKey];
  const basicAuth = Buffer.from(`${cleanClientId}:${cleanSecret}`).toString('base64');
  const cleanScope = (scope && String(scope).trim()) || 'payment:transaction:write payment:transaction:read';

  const formBody = new URLSearchParams({
    grant_type: 'client_credentials',
    scope: cleanScope
  });

  const startedAt = Date.now();
  const res = await rawRequest(targetUrl, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`
    },
    body: formBody.toString()
  });
  const durationMs = Date.now() - startedAt;
  const extracted = extractTokenInfo(res.json);
  const isSuccess = Boolean(extracted.access_token);

  return {
    success: isSuccess,
    auth_scheme: 'go_auth_client_credentials',
    environment: envKey,
    endpoint_used: targetUrl,
    client_id: cleanClientId,
    scope_requested: cleanScope,
    scope_granted: extracted.scope || cleanScope,
    http_status: res.status,
    duration_ms: durationMs,
    access_token: extracted.access_token,
    expires_in: extracted.expires_in,
    token_type: extracted.token_type || 'Bearer',
    raw_response: res.json !== null ? res.json : res.text,
    error: !isSuccess
      ? (res.error || (res.json && (res.json.error_description || res.json.error || res.json.message)) || `HTTP ${res.status}`)
      : null
  };
}

async function fetchAccessTokenOnly({
  refresh_token,
  client_id,
  app_version,
  method = SAVED_WINNING_METHOD,
  stop_on_first_success = true
}) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cleanClientId = (client_id && String(client_id).trim()) || DEFAULT_CLIENT_ID;
  const cleanAppVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const selectedMethod = (method && String(method).trim()) || SAVED_WINNING_METHOD;

  const allAttempts = buildTokenAttempts({
    refresh_token: cleanRefresh,
    client_id: cleanClientId,
    app_version: cleanAppVer
  });

  const isMulti = selectedMethod === 'auto_all' || selectedMethod === 'compare_all';
  const targetAttempts = isMulti
    ? allAttempts
    : allAttempts.filter((item) => item.id === selectedMethod);

  if (targetAttempts.length === 0) {
    throw new Error(`Metode token tidak dikenal: ${selectedMethod}`);
  }

  const attemptsLog = [];
  const successfulMethods = [];
  const failedMethods = [];
  let winner = null;

  for (let idx = 0; idx < targetAttempts.length; idx++) {
    const att = targetAttempts[idx];
    const startedAt = Date.now();
    const res = await rawRequest(att.url, att.options);
    const durationMs = Date.now() - startedAt;
    const extracted = extractTokenInfo(res.json);
    const isSuccess = Boolean(extracted.access_token);

    const entry = {
      step: idx + 1,
      id: att.id,
      short_name: att.short_name,
      label: att.label,
      url: att.url,
      status: isSuccess ? 'BERHASIL' : 'GAGAL',
      http_status: res.status,
      duration_ms: durationMs,
      ok: res.ok,
      got_access_token: isSuccess,
      error: res.error || (res.json && (res.json.error || res.json.message)) || null,
      extracted: isSuccess ? extracted : null,
      payload_sent: att.payload_sent,
      response_body: res.json !== null ? res.json : (res.text ? res.text.slice(0, 1000) : null)
    };

    attemptsLog.push(entry);

    if (isSuccess) {
      successfulMethods.push({
        step: idx + 1,
        id: att.id,
        short_name: att.short_name,
        label: att.label,
        url: att.url,
        http_status: res.status,
        duration_ms: durationMs,
        extracted
      });
      if (!winner) {
        winner = { entry, extracted, raw: res.json !== null ? res.json : res.text };
      }
      if (stop_on_first_success && selectedMethod === 'auto_all') {
        break;
      }
    } else {
      failedMethods.push({
        step: idx + 1,
        id: att.id,
        short_name: att.short_name,
        url: att.url,
        http_status: res.status,
        duration_ms: durationMs,
        reason: entry.error || `HTTP ${res.status}`
      });
    }
  }

  const summary = {
    saved_winning_method: SAVED_WINNING_METHOD,
    total_tested: attemptsLog.length,
    total_success: successfulMethods.length,
    total_failed: failedMethods.length,
    winning_method_id: winner ? winner.entry.id : null,
    winning_method_name: winner ? winner.entry.short_name : null,
    winning_endpoint: winner ? winner.entry.url : null
  };

  if (winner) {
    return {
      success: true,
      warning: 'Token dari /goid/token (go-biz-web-new) hanya untuk API Dashboard GoBiz, bukan untuk /integrations/payment/.../v2/transactions yang membutuhkan OAuth2 client_credentials (payment:transaction:write).',
      saved_winning_method: SAVED_WINNING_METHOD,
      selected_method: selectedMethod,
      method_used: winner.entry.id,
      method_name: winner.entry.short_name,
      endpoint_used: winner.entry.url,
      http_status: winner.entry.http_status,
      client_id: cleanClientId,
      app_version: cleanAppVer,
      access_token: winner.extracted.access_token,
      refresh_token: winner.extracted.refresh_token || cleanRefresh,
      expires_in: winner.extracted.expires_in,
      token_type: winner.extracted.token_type || 'Bearer',
      summary,
      successful_methods: successfulMethods,
      failed_methods: failedMethods,
      raw_response: winner.raw,
      attempts: attemptsLog
    };
  }

  const last = attemptsLog[attemptsLog.length - 1] || {};
  return {
    success: false,
    saved_winning_method: SAVED_WINNING_METHOD,
    selected_method: selectedMethod,
    http_status: last.http_status || 400,
    client_id: cleanClientId,
    app_version: cleanAppVer,
    access_token: null,
    refresh_token: cleanRefresh,
    summary,
    successful_methods: successfulMethods,
    failed_methods: failedMethods,
    error: 'Tidak ada metode yang berhasil mengembalikan access_token.',
    attempts: attemptsLog
  };
}

module.exports = {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  SAVED_WINNING_METHOD,
  OAUTH2_TOKEN_ENDPOINTS,
  TOKEN_METHOD_CATALOG,
  buildGobizHeaders,
  rawRequest,
  fetchClientCredentialsToken,
  fetchAccessTokenOnly
};
