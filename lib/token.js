const crypto = require('crypto');

const DEFAULT_CLIENT_ID = 'go-biz-web-new';
const DEFAULT_APP_VERSION = 'platform-v3.131.0-93e290ae';
const DEFAULT_ENDPOINT = 'https://api.gobiz.co.id/goid/token';
const SAVED_WINNING_METHOD = 'gobiz_wrapped_data_goid_token';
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
  const refresh_token = d.refresh_token || obj.refresh_token || null;
  const expires_in = d.expires_in || d.expires || obj.expires_in || null;
  const token_type = d.token_type || obj.token_type || null;

  return { access_token, refresh_token, expires_in, token_type };
}

function buildGobizHeaders({ appVersion = DEFAULT_APP_VERSION, uniqueId, accessToken = null }) {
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
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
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

async function rawRequest(url, options = {}, timeoutMs = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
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

async function fetchAccessTokenOnly({
  refresh_token,
  client_id = DEFAULT_CLIENT_ID,
  app_version = DEFAULT_APP_VERSION
}) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cleanClientId = (client_id && String(client_id).trim()) || DEFAULT_CLIENT_ID;
  const cleanAppVer = (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION;
  const headers = buildGobizHeaders({ appVersion: cleanAppVer, uniqueId: crypto.randomUUID() });
  const payload = {
    client_id: cleanClientId,
    grant_type: 'refresh_token',
    data: { refresh_token: cleanRefresh }
  };

  const startedAt = Date.now();
  const res = await rawRequest(DEFAULT_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const durationMs = Date.now() - startedAt;
  const extracted = extractTokenInfo(res.json);
  const isSuccess = Boolean(extracted.access_token);

  return {
    success: isSuccess,
    method_used: SAVED_WINNING_METHOD,
    endpoint_used: DEFAULT_ENDPOINT,
    http_status: res.status,
    duration_ms: durationMs,
    access_token: extracted.access_token,
    refresh_token: extracted.refresh_token || cleanRefresh,
    expires_in: extracted.expires_in,
    token_type: extracted.token_type || 'Bearer',
    error: !isSuccess
      ? (res.error || (res.json && (res.json.error || res.json.message)) || `HTTP ${res.status}`)
      : null,
    raw_response: res.json !== null ? res.json : res.text
  };
}

module.exports = {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  SAVED_WINNING_METHOD,
  buildGobizHeaders,
  rawRequest,
  fetchAccessTokenOnly
};
