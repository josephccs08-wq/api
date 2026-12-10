const crypto = require('crypto');

const DEFAULT_CLIENT_ID = process.env.GOBIZ_CLIENT_ID || 'go-biz-web-new';
const DEFAULT_APP_VERSION = process.env.GOBIZ_APP_VERSION || 'platform-v3.131.0-93e290ae';
const GOID_BASE_URL = 'https://api.gobiz.co.id';
const DEFAULT_TIMEOUT_MS = Number(process.env.GOBIZ_TIMEOUT_MS || 12000);

function createUniqueId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildGobizHeaders(options) {
  const opts = options || {};
  const headers = {
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'id',
    'Authentication-Type': 'go-id',
    'Content-Type': 'application/json',
    'Gojek-Country-Code': 'ID',
    'Gojek-Timezone': 'Asia/Jakarta',
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'X-AppVersion': opts.appVersion || DEFAULT_APP_VERSION,
    'X-PhoneMake': 'Android 10',
    'X-PhoneModel': 'K',
    'X-Platform': 'Web',
    'X-User-Locale': 'id-ID',
    'X-User-Type': 'merchant',
    'x-DeviceOS': 'Web',
    'x-appId': 'go-biz-web-dashboard',
    'x-uniqueid': opts.uniqueId || createUniqueId()
  };

  if (opts.bearerToken) {
    headers['Authorization'] = 'Bearer ' + opts.bearerToken;
  } else {
    headers['Authorization'] = 'Bearer';
  }

  return headers;
}

async function fetchWithTimeout(url, fetchOptions, timeoutMs) {
  const limit = timeoutMs || DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(function () {
    controller.abort();
  }, limit);

  try {
    return await fetch(url, Object.assign({}, fetchOptions, { signal: controller.signal }));
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Request ke server GoBiz timeout setelah ' + limit + ' ms.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function extractTokenFields(payload) {
  if (!payload || typeof payload !== 'object') {
    return { access_token: null, refresh_token: null, otp_token: null };
  }
  const nested = payload.data && typeof payload.data === 'object' ? payload.data : {};
  return {
    access_token: payload.access_token || nested.access_token || null,
    refresh_token: payload.refresh_token || nested.refresh_token || null,
    otp_token: payload.otp_token || nested.otp_token || null
  };
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') {
    return { is_jwt: false, reason: 'Token kosong atau bukan string' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return {
      is_jwt: false,
      format: 'opaque_token',
      length: token.length
    };
  }

  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decodedStr = Buffer.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(decodedStr);
    const nowSec = Math.floor(Date.now() / 1000);

    let expiryStatus = 'NO_EXP_CLAIM';
    let remainingSeconds = null;
    if (typeof claims.exp === 'number') {
      remainingSeconds = claims.exp - nowSec;
      expiryStatus = remainingSeconds > 0 ? 'VALID_NOT_EXPIRED' : 'EXPIRED';
    }

    return {
      is_jwt: true,
      expiry_status: expiryStatus,
      remaining_seconds: remainingSeconds,
      claims: claims
    };
  } catch (err) {
    return {
      is_jwt: false,
      decode_error: err.message
    };
  }
}

async function postGobizJson(endpoint, bodyObj, headerOpts) {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : '/' + endpoint;
  const targetUrl = GOID_BASE_URL + cleanEndpoint;
  const headers = buildGobizHeaders(headerOpts);

  const response = await fetchWithTimeout(targetUrl, {
    method: 'POST',
    headers: headers,
    body: JSON.stringify(bodyObj)
  });

  const rawText = await response.text();
  let parsedData;
  try {
    parsedData = JSON.parse(rawText);
  } catch (e) {
    parsedData = { raw_text: rawText };
  }

  return {
    status: response.status,
    ok: response.ok,
    url: targetUrl,
    data: parsedData
  };
}

async function getGobizJson(urlOrPath, bearerToken, headerOpts) {
  const targetUrl = urlOrPath.startsWith('http')
    ? urlOrPath
    : GOID_BASE_URL + (urlOrPath.startsWith('/') ? urlOrPath : '/' + urlOrPath);

  const headers = buildGobizHeaders(Object.assign({}, headerOpts, { bearerToken }));
  delete headers['Content-Type'];

  const response = await fetchWithTimeout(targetUrl, {
    method: 'GET',
    headers: headers
  });

  const rawText = await response.text();
  let parsedData;
  try {
    parsedData = JSON.parse(rawText);
  } catch (e) {
    parsedData = { raw_text: rawText };
  }

  return {
    status: response.status,
    ok: response.ok,
    url: targetUrl,
    data: parsedData
  };
}

module.exports = {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  GOID_BASE_URL,
  createUniqueId,
  buildGobizHeaders,
  extractTokenFields,
  decodeJwtPayload,
  postGobizJson,
  getGobizJson
};
