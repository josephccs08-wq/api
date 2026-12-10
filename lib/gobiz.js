const GOBIZ_CONFIG = {
  version: '1.5.0',
  client_id: 'go-biz-web-new',
  app_version: 'platform-v3.131.0-93e290ae',
  auth_base_url: 'https://api.gobiz.co.id',
  portal_base_url: 'https://portal.gofoodmerchant.co.id',
  default_date_range: 'this_week',
  default_rsc: 'Nf-M3sEPUGA4gpLy',
  default_timeout_ms: 15000
};

/**
 * Menormalkan nomor telepon dan country_code (default: 62).
 * Menghapus karakter non-digit, menghapus awalan '0' atau kode negara ganda.
 */
function normalizePhone(rawPhone, rawCountryCode = '62') {
  const countryCode = String(rawCountryCode || '62').replace(/\D/g, '') || '62';
  let digits = String(rawPhone || '').replace(/\D/g, '');

  if (digits.startsWith(countryCode) && digits.length > countryCode.length + 5) {
    digits = digits.slice(countryCode.length);
  }
  digits = digits.replace(/^0+/, '');

  return {
    country_code: countryCode,
    phone_number: digits,
    e164: digits ? `+${countryCode}${digits}` : ''
  };
}

/**
 * Decode payload JWT (tanpa verifikasi signature) atau inspeksi token opaque.
 */
function inspectToken(token) {
  if (!token || typeof token !== 'string') {
    return {
      valid_format: false,
      type: 'empty',
      expired: true,
      expires_at: null,
      issued_at: null,
      subject: null,
      claims: null
    };
  }

  const trimmed = token.trim();
  const parts = trimmed.split('.');

  if (parts.length === 3) {
    try {
      const base64Url = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64Url.padEnd(base64Url.length + ((4 - (base64Url.length % 4)) % 4), '=');
      const decodedJson = Buffer.from(padded, 'base64').toString('utf8');
      const claims = JSON.parse(decodedJson);

      const nowSec = Math.floor(Date.now() / 1000);
      const exp = typeof claims.exp === 'number' ? claims.exp : null;
      const iat = typeof claims.iat === 'number' ? claims.iat : null;
      const expired = exp !== null ? exp <= nowSec : false;

      return {
        valid_format: true,
        type: 'jwt',
        expired,
        expires_in_seconds: exp !== null ? Math.max(0, exp - nowSec) : null,
        issued_at: iat ? new Date(iat * 1000).toISOString() : null,
        expires_at: exp ? new Date(exp * 1000).toISOString() : null,
        subject: claims.sub || claims.user_id || claims.merchant_id || null,
        claims
      };
    } catch {
      // Fallback ke opaque jika payload bukan JSON valid
    }
  }

  return {
    valid_format: trimmed.length >= 8,
    type: 'opaque',
    expired: false,
    expires_in_seconds: null,
    issued_at: null,
    expires_at: null,
    subject: null,
    claims: null,
    token_length: trimmed.length
  };
}

/**
 * Fetch dengan timeout menggunakan AbortController.
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = GOBIZ_CONFIG.default_timeout_ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const rawText = await response.text();
    let parsedJson = null;

    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      parsedJson = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      headers: Object.fromEntries(response.headers.entries()),
      rawText,
      json: parsedJson
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Request timeout setelah ${timeoutMs}ms ke ${url}`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function buildGobizHeaders(accessToken = '', extraCookie = '') {
  const cookies = [];
  if (accessToken) {
    cookies.push(`go_biz_token=${accessToken}`);
  }
  if (extraCookie && typeof extraCookie === 'string') {
    cookies.push(extraCookie.trim().replace(/;+$/, ''));
  }

  const headers = {
    'Accept': 'application/json, text/plain, */*',
    'Content-Type': 'application/json',
    'User-Agent': `Mozilla/5.0 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
    'X-App-Version': GOBIZ_CONFIG.app_version,
    'Origin': GOBIZ_CONFIG.portal_base_url,
    'Referer': `${GOBIZ_CONFIG.portal_base_url}/`
  };

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  if (cookies.length > 0) {
    headers['Cookie'] = cookies.join('; ');
  }

  return headers;
}

/**
 * Step 1: Request OTP ke GoBiz
 */
async function requestOtp({ phone_number, country_code = '62', client_id = GOBIZ_CONFIG.client_id }) {
  const normalized = normalizePhone(phone_number, country_code);
  if (!normalized.phone_number) {
    throw new Error('Nomor telepon (phone_number) wajib diisi.');
  }

  const url = `${GOBIZ_CONFIG.auth_base_url}/goid/login/request`;
  const payload = {
    client_id: client_id || GOBIZ_CONFIG.client_id,
    phone_number: normalized.phone_number,
    country_code: normalized.country_code
  };

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: buildGobizHeaders(),
    body: JSON.stringify(payload)
  });

  const otpToken =
    res.json?.data?.otp_token ||
    res.json?.otp_token ||
    res.json?.data?.token ||
    res.json?.token ||
    null;

  return {
    success: res.ok && Boolean(otpToken || res.json?.success !== false),
    http_status: res.status,
    normalized_phone: normalized,
    otp_token: otpToken,
    data: res.json || res.rawText
  };
}

/**
 * Step 2: Verifikasi OTP & tukar menjadi access_token / refresh_token
 */
async function verifyOtp({ otp_token, otp, client_id = GOBIZ_CONFIG.client_id }) {
  if (!otp_token || !otp) {
    throw new Error('otp_token dan otp wajib diisi.');
  }

  const url = `${GOBIZ_CONFIG.auth_base_url}/goid/token`;
  const payload = {
    client_id: client_id || GOBIZ_CONFIG.client_id,
    grant_type: 'otp',
    otp_token: String(otp_token).trim(),
    otp: String(otp).trim()
  };

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: buildGobizHeaders(),
    body: JSON.stringify(payload)
  });

  const accessToken =
    res.json?.access_token ||
    res.json?.data?.access_token ||
    null;
  const refreshToken =
    res.json?.refresh_token ||
    res.json?.data?.refresh_token ||
    null;

  return {
    success: res.ok && Boolean(accessToken),
    http_status: res.status,
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: res.json?.token_type || res.json?.data?.token_type || 'Bearer',
    expires_in: res.json?.expires_in || res.json?.data?.expires_in || null,
    inspection: inspectToken(accessToken),
    data: res.json || res.rawText
  };
}

/**
 * Refresh access_token menggunakan refresh_token
 */
async function refreshAccessToken({ refresh_token, client_id = GOBIZ_CONFIG.client_id }) {
  if (!refresh_token) {
    throw new Error('refresh_token wajib diisi.');
  }

  const url = `${GOBIZ_CONFIG.auth_base_url}/goid/token`;
  const payload = {
    client_id: client_id || GOBIZ_CONFIG.client_id,
    grant_type: 'refresh_token',
    refresh_token: String(refresh_token).trim()
  };

  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: buildGobizHeaders(),
    body: JSON.stringify(payload)
  });

  const accessToken =
    res.json?.access_token ||
    res.json?.data?.access_token ||
    null;
  const nextRefreshToken =
    res.json?.refresh_token ||
    res.json?.data?.refresh_token ||
    refresh_token;

  return {
    success: res.ok && Boolean(accessToken),
    http_status: res.status,
    access_token: accessToken,
    refresh_token: nextRefreshToken,
    token_type: res.json?.token_type || res.json?.data?.token_type || 'Bearer',
    expires_in: res.json?.expires_in || res.json?.data?.expires_in || null,
    inspection: inspectToken(accessToken),
    data: res.json || res.rawText
  };
}

/**
 * Mengecek kelayakan pakai access_token secara lokal & opsional probe ke endpoint GoBiz.
 */
async function checkAccessToken(access_token, probeRemote = true) {
  const inspection = inspectToken(access_token);
  if (!access_token || !inspection.valid_format) {
    return {
      can_use: false,
      reason: 'Token kosong atau format tidak valid',
      inspection
    };
  }

  if (inspection.type === 'jwt' && inspection.expired) {
    return {
      can_use: false,
      reason: 'Token JWT sudah kedaluwarsa (expired)',
      inspection
    };
  }

  if (!probeRemote) {
    return {
      can_use: true,
      reason: 'Token valid secara struktur/waktu',
      inspection
    };
  }

  try {
    const res = await fetchWithTimeout(`${GOBIZ_CONFIG.auth_base_url}/goid/users/me`, {
      method: 'GET',
      headers: buildGobizHeaders(access_token)
    }, 8000);

    const unauthorized = res.status === 401 || res.status === 403;
    return {
      can_use: !unauthorized && res.ok,
      http_status: res.status,
      reason: unauthorized
        ? 'Token ditolak oleh server GoBiz (401/403)'
        : res.ok
        ? 'Token aktif dan diterima server GoBiz'
        : `Respons server tidak biasa (HTTP ${res.status})`,
      inspection,
      profile_preview: res.json || null
    };
  } catch (err) {
    return {
      can_use: !inspection.expired,
      reason: `Probe jaringan gagal (${err.message}); status berdasarkan inspeksi lokal`,
      inspection
    };
  }
}

function toNumber(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^\d.-]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

/**
 * Normalisasi satu item transaksi dari berbagai bentuk payload GoBiz/GoFood Merchant.
 */
function normalizeTransactionItem(raw, idx = 0) {
  const grossAmount = toNumber(
    raw?.gross_amount ??
      raw?.total_amount ??
      raw?.amount ??
      raw?.price ??
      raw?.transaction_amount ??
      0
  );

  const merchantShare = toNumber(
    raw?.merchant_share ??
      raw?.net_amount ??
      raw?.payout_amount ??
      raw?.settlement_amount ??
      grossAmount
  );

  return {
    id: raw?.id || raw?.transaction_id || raw?.order_id || `trx_${idx + 1}`,
    order_id: raw?.order_id || raw?.id || null,
    timestamp: raw?.created_at || raw?.transaction_time || raw?.timestamp || raw?.date || null,
    status: raw?.status || raw?.transaction_status || 'UNKNOWN',
    payment_method: raw?.payment_method || raw?.channel || raw?.payment_type || 'QRIS/GOBIZ',
    gross_amount: grossAmount,
    merchant_share: merchantShare,
    raw
  };
}

/**
 * Parser response transaksi baik format JSON murni maupun Next.js RSC stream.
 */
function parseTransactionsPayload(rawText, parsedJson = null) {
  const candidates = [];

  const collectObjects = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && ('gross_amount' in item || 'amount' in item || 'order_id' in item || 'transaction_id' in item)) {
          candidates.push(item);
        } else {
          collectObjects(item);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      if (Array.isArray(node.transactions)) candidates.push(...node.transactions);
      if (Array.isArray(node.items)) candidates.push(...node.items);
      if (node.data && Array.isArray(node.data.transactions)) candidates.push(...node.data.transactions);
      if (node.data && Array.isArray(node.data.items)) candidates.push(...node.data.items);
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') {
          collectObjects(val);
        }
      }
    }
  };

  if (parsedJson) {
    collectObjects(parsedJson);
  }

  // Jika belum ketemu atau respon berupa Next.js RSC flight stream (baris "1:{...}")
  if (candidates.length === 0 && typeof rawText === 'string' && rawText.trim().length > 0) {
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const afterColon = line.slice(colonIdx + 1).trim();
        if (afterColon.startsWith('{') || afterColon.startsWith('[')) {
          try {
            const chunkObj = JSON.parse(afterColon);
            collectObjects(chunkObj);
          } catch {
            // Abaikan chunk RSC non-JSON
          }
        }
      }
    }

    // Fallback regex jika ada objek JSON tersemat dengan gross_amount / amount
    if (candidates.length === 0) {
      const jsonBlockRegex = /\{[^{}]*"(?:gross_amount|merchant_share|transaction_id|order_id)"[^{}]*\}/g;
      const matches = rawText.match(jsonBlockRegex) || [];
      for (const m of matches) {
        try {
          candidates.push(JSON.parse(m));
        } catch {
          // Lewati blok tidak valid
        }
      }
    }
  }

  // Deduplikasi berdasarkan id / order_id / kombinasi timestamp + gross_amount
  const seen = new Set();
  const uniqueTransactions = [];
  for (let i = 0; i < candidates.length; i++) {
    const norm = normalizeTransactionItem(candidates[i], i);
    const key = `${norm.id}|${norm.timestamp || ''}|${norm.gross_amount}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueTransactions.push(norm);
    }
  }

  const totalTransactions = uniqueTransactions.length;
  const totalGrossAmount = uniqueTransactions.reduce((acc, t) => acc + t.gross_amount, 0);
  const totalMerchantShare = uniqueTransactions.reduce((acc, t) => acc + t.merchant_share, 0);

  return {
    transactions: uniqueTransactions,
    summary: {
      total_transactions: totalTransactions,
      total_gross_amount: totalGrossAmount,
      total_merchant_share: totalMerchantShare,
      currency: 'IDR'
    }
  };
}

/**
 * Mengambil data history transaksi dari https://portal.gofoodmerchant.co.id/id/transactions
 */
async function getTransactionHistory({
  access_token = '',
  date_range = GOBIZ_CONFIG.default_date_range,
  _rsc = GOBIZ_CONFIG.default_rsc,
  cookie = ''
}) {
  const safeDateRange = date_range || GOBIZ_CONFIG.default_date_range;
  const safeRsc = _rsc || GOBIZ_CONFIG.default_rsc;

  const url = new URL(`${GOBIZ_CONFIG.portal_base_url}/id/transactions`);
  url.searchParams.set('date_range', safeDateRange);
  if (safeRsc) {
    url.searchParams.set('_rsc', safeRsc);
  }

  const headers = buildGobizHeaders(access_token, cookie);
  headers['Accept'] = 'text/x-component, application/json, text/plain, */*';
  headers['RSC'] = '1';
  headers['Next-Router-State-Tree'] = '%5B%22%22%2C%7B%22children%22%3A%5B%22(dashboard)%22%2C%7B%22children%22%3A%5B%22id%22%2C%7B%22children%22%3A%5B%22transactions%22%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%5D%7D%5D%7D%5D%7D%5D%7D%5D';

  const res = await fetchWithTimeout(url.toString(), {
    method: 'GET',
    headers
  });

  const contentType = res.headers['content-type'] || '';
  const isRsc = contentType.includes('text/x-component') || res.rawText.includes('1:{');
  const parsed = parseTransactionsPayload(res.rawText, res.json);

  return {
    success: res.ok,
    http_status: res.status,
    transactions: parsed.transactions,
    summary: parsed.summary,
    meta: {
      endpoint: url.toString(),
      date_range: safeDateRange,
      _rsc: safeRsc,
      format: isRsc ? 'nextjs_rsc' : res.json ? 'json' : 'text',
      has_auth_token: Boolean(access_token),
      has_cookie: Boolean(cookie),
      fetched_at: new Date().toISOString()
    },
    raw_preview: parsed.transactions.length === 0 ? res.rawText.slice(0, 600) : undefined
  };
}

module.exports = {
  GOBIZ_CONFIG,
  normalizePhone,
  inspectToken,
  requestOtp,
  verifyOtp,
  refreshAccessToken,
  checkAccessToken,
  parseTransactionsPayload,
  getTransactionHistory
};
