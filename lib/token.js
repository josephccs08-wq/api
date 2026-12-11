const crypto = require('crypto');

const DEFAULT_CLIENT_ID = 'go-biz-web-new';
const APP_VERSION = 'platform-v3.131.0-93e290ae';
const TIMEOUT_MS = 15000;

const TOKEN_ENDPOINTS = [
  'https://api.gobiz.co.id/goid/token',
  'https://api.gobiz.co.id/oauth/token',
  'https://api.gobiz.co.id/goid/oauth/token',
  'https://api.gobiz.co.id/v1/oauth/token',
  'https://api.gobiz.co.id/auth/token',
  'https://gobiz.co.id/goid/token',
  'https://gobiz.co.id/oauth/token',
  'https://portal.gofoodmerchant.co.id/api/auth/token',
  'https://portal.gofoodmerchant.co.id/goid/token',
  'https://accounts.gojek.com/oauth2/token',
  'https://api.gojekapi.com/goid/token',
  'https://api.gojekapi.com/oauth/token'
];

function decodeJwtClaims(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    return JSON.parse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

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

/**
 * Menghasilkan daftar variasi metode request yang HANYA memakai refresh_token dan client_id
 * (tanpa cookie sesi manual dan tanpa kredensial login/OTP).
 */
function buildTokenAttempts({ refresh_token, client_id }) {
  const rt = refresh_token.trim();
  const cid = client_id.trim();
  const uniqueId = crypto.randomUUID();
  const timestamp = String(Date.now());

  const webHeaders = {
    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 GoBizWeb/${APP_VERSION}`,
    'X-App-Version': APP_VERSION,
    'X-Unique-Id': uniqueId,
    'X-Timestamp': timestamp,
    'Origin': 'https://portal.gofoodmerchant.co.id',
    'Referer': 'https://portal.gofoodmerchant.co.id/'
  };

  const mobileHeaders = {
    'User-Agent': `GoBiz/4.0 (Android 13; SM-A105F) Gojek/${APP_VERSION}`,
    'X-App-Version': APP_VERSION,
    'X-Unique-Id': uniqueId,
    'X-Device-Id': uniqueId
  };

  const attempts = [];

  for (const ep of TOKEN_ENDPOINTS) {
    const isGojek = ep.includes('gojek');
    const hdrs = isGojek ? mobileHeaders : webHeaders;
    const slug = ep
      .replace(/^https?:\/\//, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

    // 1. JSON dengan grant_type: "refresh_token"
    attempts.push({
      id: `json_grant_${slug}`,
      label: `POST JSON (grant_type=refresh_token) -> ${ep}`,
      url: ep,
      options: {
        method: 'POST',
        headers: {
          ...hdrs,
          'Content-Type': 'application/json',
          'Accept': 'application/json, */*'
        },
        body: JSON.stringify({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: rt
        })
      }
    });

    // 2. JSON minimal (hanya client_id & refresh_token)
    attempts.push({
      id: `json_min_${slug}`,
      label: `POST JSON (client_id + refresh_token) -> ${ep}`,
      url: ep,
      options: {
        method: 'POST',
        headers: {
          ...hdrs,
          'Content-Type': 'application/json',
          'Accept': 'application/json, */*'
        },
        body: JSON.stringify({
          client_id: cid,
          refresh_token: rt
        })
      }
    });

    // 3. JSON camelCase (clientId & refreshToken & grantType)
    attempts.push({
      id: `json_camel_${slug}`,
      label: `POST JSON camelCase -> ${ep}`,
      url: ep,
      options: {
        method: 'POST',
        headers: {
          ...hdrs,
          'Content-Type': 'application/json',
          'Accept': 'application/json, */*'
        },
        body: JSON.stringify({
          clientId: cid,
          grantType: 'refresh_token',
          refreshToken: rt
        })
      }
    });

    // 4. Form URL-Encoded (application/x-www-form-urlencoded)
    attempts.push({
      id: `form_${slug}`,
      label: `POST Form URL-Encoded -> ${ep}`,
      url: ep,
      options: {
        method: 'POST',
        headers: {
          ...hdrs,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, */*'
        },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: rt
        }).toString()
      }
    });

    // 5. Form URL-Encoded dengan scope=offline_access
    attempts.push({
      id: `form_scope_${slug}`,
      label: `POST Form + scope=offline_access -> ${ep}`,
      url: ep,
      options: {
        method: 'POST',
        headers: {
          ...hdrs,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json, */*'
        },
        body: new URLSearchParams({
          client_id: cid,
          grant_type: 'refresh_token',
          refresh_token: rt,
          scope: 'offline_access'
        }).toString()
      }
    });
  }

  return attempts;
}

const TOKEN_METHOD_CATALOG = buildTokenAttempts({
  refresh_token: 'SAMPLE_REFRESH_TOKEN',
  client_id: DEFAULT_CLIENT_ID
}).map((a) => ({
  id: a.id,
  label: a.label,
  url: a.url
}));

/**
 * Mencoba mengambil access_token HANYA dengan refresh_token dan client_id.
 * Jika method === 'auto_all', mencoba seluruh variasi sampai ada yang mengembalikan access_token.
 * Jika method spesifik dipilih, hanya menjalankan metode tersebut.
 */
async function fetchAccessTokenOnly({ refresh_token, client_id, method = 'auto_all' }) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const cleanRefresh = refresh_token.trim();
  const cleanClientId = (client_id && String(client_id).trim()) || DEFAULT_CLIENT_ID;
  const selectedMethod = (method && String(method).trim()) || 'auto_all';
  const jwtClaims = decodeJwtClaims(cleanRefresh);

  const allAttempts = buildTokenAttempts({
    refresh_token: cleanRefresh,
    client_id: cleanClientId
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
      response_body: res.json !== null ? res.json : (res.text ? res.text.slice(0, 500) : null)
    });

    if (extracted.access_token) {
      return {
        success: true,
        selected_method: selectedMethod,
        method_used: att.id,
        endpoint_used: att.url,
        http_status: res.status,
        client_id: cleanClientId,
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
    access_token: null,
    refresh_token: cleanRefresh,
    refresh_token_decoded: jwtClaims || 'bukan JWT (token opaque/terenkripsi)',
    total_attempts_run: attemptsLog.length,
    error: 'Belum mendapatkan access_token hanya dengan kombinasi refresh_token dan client_id pada percobaan yang dijalankan. Periksa response_body tiap attempt untuk melihat pesan server.',
    attempts: attemptsLog
  };
}

module.exports = {
  DEFAULT_CLIENT_ID,
  TOKEN_METHOD_CATALOG,
  fetchAccessTokenOnly
};
