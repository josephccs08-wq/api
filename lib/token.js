const crypto = require('crypto');

const DEFAULT_CLIENT_ID = 'go-biz-web-new';
const DEFAULT_APP_VERSION = 'platform-v3.131.0-93e290ae';
const DEFAULT_ENDPOINT = 'https://api.gobiz.co.id/goid/token';
const TIMEOUT_MS = 15000;

function extractTokenInfo(obj) {
  if (!obj || typeof obj !== 'object') {
    return { access_token: null, refresh_token: null, expires_in: null, token_type: null };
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

  return { access_token, refresh_token, expires_in, token_type };
}

function buildGobizHeaders({ appVersion, uniqueId }) {
  return {
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'id',
    'Authentication-Type': 'go-id',
    'Authorization': 'Bearer',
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

/**
 * Menyusun variasi request yang meniru format sukses:
 * POST https://api.gobiz.co.id/goid/token dengan payload terbungkus { client_id, grant_type: 'refresh_token', data: { refresh_token } }
 * serta fallback variasi kompatibel HANYA memakai refresh_token dan client_id.
 */
function buildTokenAttempts({ refresh_token, client_id, app_version }) {
  const rt = refresh_token.trim();
  const cid = client_id.trim();
  const appVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const uniqueId = crypto.randomUUID();
  const headers = buildGobizHeaders({ appVersion: appVer, uniqueId });

  const candidates = [
    // Pola utama yang berhasil (data.refresh_token + header lengkap GoBizWeb)
    {
      id: 'gobiz_wrapped_data_goid_token',
      label: '1. [Utama] POST /goid/token payload { client_id, grant_type: "refresh_token", data: { refresh_token } }',
      url: DEFAULT_ENDPOINT,
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        data: { refresh_token: rt }
      },
      headers
    },
    // Pola flat JSON pada endpoint yang sama
    {
      id: 'gobiz_flat_json_goid_token',
      label: '2. POST /goid/token payload flat { client_id, grant_type: "refresh_token", refresh_token }',
      url: DEFAULT_ENDPOINT,
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        refresh_token: rt
      },
      headers
    },
    // Pola data.refresh_token pada /oauth/token
    {
      id: 'gobiz_wrapped_data_oauth_token',
      label: '3. POST /oauth/token payload { client_id, grant_type: "refresh_token", data: { refresh_token } }',
      url: 'https://api.gobiz.co.id/oauth/token',
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        data: { refresh_token: rt }
      },
      headers
    },
    // Pola flat JSON pada /oauth/token
    {
      id: 'gobiz_flat_json_oauth_token',
      label: '4. POST /oauth/token payload flat { client_id, grant_type: "refresh_token", refresh_token }',
      url: 'https://api.gobiz.co.id/oauth/token',
      payload: {
        client_id: cid,
        grant_type: 'refresh_token',
        refresh_token: rt
      },
      headers
    },
    // Pola pada portal.gofoodmerchant.co.id
    {
      id: 'portal_wrapped_data_token',
      label: '5. POST portal.gofoodmerchant.co.id/api/auth/token (data.refresh_token)',
      url: 'https://portal.gofoodmerchant.co.id/api/auth/token',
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
  label: a.label,
  url: a.url
}));

async function fetchAccessTokenOnly({
  refresh_token,
  client_id,
  app_version,
  method = 'gobiz_wrapped_data_goid_token'
}) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cleanClientId = (client_id && String(client_id).trim()) || DEFAULT_CLIENT_ID;
  const cleanAppVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const selectedMethod = (method && String(method).trim()) || 'gobiz_wrapped_data_goid_token';

  const allAttempts = buildTokenAttempts({
    refresh_token: cleanRefresh,
    client_id: cleanClientId,
    app_version: cleanAppVer
  });

  const targetAttempts = selectedMethod === 'auto_all'
    ? allAttempts
    : allAttempts.filter((item) => item.id === selectedMethod);

  if (targetAttempts.length === 0) {
    throw new Error(`Metode tidak dikenal: ${selectedMethod}`);
  }

  const attemptsLog = [];

  for (const att of targetAttempts) {
    const res = await rawRequest(att.url, att.options);
    const extracted = extractTokenInfo(res.json);

    attemptsLog.push({
      id: att.id,
      label: att.label,
      url: att.url,
      http_status: res.status,
      ok: res.ok,
      got_access_token: Boolean(extracted.access_token),
      error: res.error || null,
      payload_sent: att.payload_sent,
      response_body: res.json !== null ? res.json : (res.text ? res.text.slice(0, 1000) : null)
    });

    if (extracted.access_token) {
      return {
        success: true,
        selected_method: selectedMethod,
        method_used: att.id,
        endpoint_used: att.url,
        http_status: res.status,
        client_id: cleanClientId,
        app_version: cleanAppVer,
        access_token: extracted.access_token,
        refresh_token: extracted.refresh_token || cleanRefresh,
        expires_in: extracted.expires_in,
        token_type: extracted.token_type || 'Bearer',
        raw_response: res.json !== null ? res.json : res.text,
        attempts: attemptsLog
      };
    }
  }

  const last = attemptsLog[attemptsLog.length - 1] || {};
  return {
    success: false,
    selected_method: selectedMethod,
    http_status: last.http_status || 400,
    client_id: cleanClientId,
    app_version: cleanAppVer,
    access_token: null,
    refresh_token: cleanRefresh,
    total_attempts_run: attemptsLog.length,
    error: 'Belum mendapatkan access_token. Periksa response_body pada attempts untuk melihat detail respons server.',
    attempts: attemptsLog
  };
}

module.exports = {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  TOKEN_METHOD_CATALOG,
  fetchAccessTokenOnly
};
