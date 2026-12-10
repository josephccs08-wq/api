const express = require('express');
const path = require('path');
const {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  extractTokenFields,
  decodeJwtPayload,
  postGobizJson,
  getGobizJson
} = require('./lib/gobiz');
const { convertStaticQrisToDynamic } = require('./lib/qris');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// Izinkan akses lintas asal (CORS) agar mudah dipanggil dari aplikasi klien / frontend manapun
app.use(function (req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-AppVersion, X-Client-Id');
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  next();
});

// Serve static public assets
app.use(express.static(path.join(__dirname, 'public')));

// Health & info endpoint
app.get('/api/health', function (req, res) {
  res.json({
    success: true,
    service: 'GoBiz Merchant REST API (Stateless / No Auth Required for API)',
    default_client_id: DEFAULT_CLIENT_ID,
    default_app_version: DEFAULT_APP_VERSION,
    timestamp: new Date().toISOString()
  });
});

// 1. Login Request (Nomor HP OTP atau Email)
app.post('/api/auth/login/request', async function (req, res) {
  const body = req.body || {};
  const clientId = body.client_id || DEFAULT_CLIENT_ID;
  const appVersion = body.app_version || DEFAULT_APP_VERSION;
  const method = (body.method || (body.email ? 'email' : 'phone')).toLowerCase();

  try {
    let payload;
    if (method === 'email') {
      if (!body.email) {
        return res.status(400).json({
          success: false,
          error: 'Parameter email wajib diisi untuk login email.'
        });
      }
      payload = {
        email: String(body.email).trim(),
        login_type: body.login_type || 'password',
        client_id: clientId
      };
    } else {
      const phone = body.phone_number || body.phone;
      if (!phone) {
        return res.status(400).json({
          success: false,
          error: 'Parameter phone_number wajib diisi untuk login nomor HP.'
        });
      }
      payload = {
        client_id: clientId,
        scopes: body.scopes || 'go-biz-web-new',
        data: {
          phone_number: String(phone).trim(),
          channel_type: body.channel_type || 'SMS'
        }
      };
    }

    const result = await postGobizJson('/goid/login/request', payload, { appVersion });
    const extracted = extractTokenFields(result.data);

    return res.status(result.status).json({
      success: result.ok,
      http_status: result.status,
      method: method,
      client_id: clientId,
      otp_token: extracted.otp_token,
      data: result.data
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

// 2. Login Verify (OTP atau Email + Password -> mengembalikan access_token & refresh_token)
app.post('/api/auth/login/verify', async function (req, res) {
  const body = req.body || {};
  const clientId = body.client_id || DEFAULT_CLIENT_ID;
  const appVersion = body.app_version || DEFAULT_APP_VERSION;
  const method = (body.method || (body.password || body.email ? 'password' : 'otp')).toLowerCase();

  try {
    let payload;
    if (method === 'password' || method === 'email') {
      if (!body.email || !body.password) {
        return res.status(400).json({
          success: false,
          error: 'Parameter email dan password wajib diisi.'
        });
      }
      payload = {
        client_id: clientId,
        grant_type: 'password',
        data: {
          email: String(body.email).trim(),
          password: String(body.password),
          user_type: body.user_type || 'merchant'
        }
      };
    } else {
      const otpCode = body.otp || body.otp_code;
      if (!otpCode) {
        return res.status(400).json({
          success: false,
          error: 'Parameter otp wajib diisi.'
        });
      }
      const otpData = {
        otp: String(otpCode).trim()
      };
      if (body.otp_token) otpData.otp_token = String(body.otp_token).trim();
      if (body.phone_number || body.phone) {
        otpData.phone_number = String(body.phone_number || body.phone).trim();
      }

      payload = {
        client_id: clientId,
        grant_type: 'otp',
        data: otpData
      };
    }

    const result = await postGobizJson('/goid/token', payload, { appVersion });
    const tokens = extractTokenFields(result.data);

    return res.status(result.status).json({
      success: result.ok && Boolean(tokens.access_token || tokens.refresh_token),
      http_status: result.status,
      method: method,
      client_id: clientId,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_inspection: tokens.access_token ? decodeJwtPayload(tokens.access_token) : null,
      data: result.data
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

// 3. Refresh Access Token menggunakan refresh_token & client_id
app.post('/api/auth/refresh', async function (req, res) {
  const body = req.body || {};
  const refreshToken = body.refresh_token;
  const clientId = body.client_id || DEFAULT_CLIENT_ID;
  const appVersion = body.app_version || DEFAULT_APP_VERSION;

  if (!refreshToken) {
    return res.status(400).json({
      success: false,
      error: 'Parameter refresh_token wajib diisi.'
    });
  }

  try {
    const payload = {
      client_id: clientId,
      grant_type: 'refresh_token',
      data: {
        refresh_token: String(refreshToken).trim()
      }
    };

    const result = await postGobizJson('/goid/token', payload, { appVersion });
    const tokens = extractTokenFields(result.data);

    return res.status(result.status).json({
      success: result.ok && Boolean(tokens.access_token),
      http_status: result.status,
      client_id: clientId,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      token_inspection: tokens.access_token ? decodeJwtPayload(tokens.access_token) : null,
      data: result.data
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

// 4. Cek apakah access_token masih aktif / bisa digunakan
app.post('/api/auth/check-token', async function (req, res) {
  const body = req.body || {};
  const authHeader = req.headers['authorization'] || '';
  const bearerFromHeader = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : null;
  const accessToken = (body.access_token || bearerFromHeader || '').trim();
  const appVersion = body.app_version || DEFAULT_APP_VERSION;

  if (!accessToken) {
    return res.status(400).json({
      success: false,
      is_usable: false,
      error: 'Parameter access_token (atau header Authorization: Bearer <token>) wajib diisi.'
    });
  }

  const jwtInfo = decodeJwtPayload(accessToken);
  const probeEndpoint = body.probe_endpoint || '/v1/users/me';

  try {
    const probe = await getGobizJson(probeEndpoint, accessToken, { appVersion });
    const isUnauthorized = probe.status === 401 || probe.status === 403;
    const isUsable = probe.ok && !isUnauthorized;

    return res.status(200).json({
      success: true,
      is_usable: isUsable,
      probe_http_status: probe.status,
      probe_endpoint: probe.url,
      jwt_info: jwtInfo,
      probe_response: probe.data
    });
  } catch (err) {
    return res.status(200).json({
      success: true,
      is_usable: jwtInfo.expiry_status === 'VALID_NOT_EXPIRED',
      probe_error: err.message,
      jwt_info: jwtInfo
    });
  }
});

// 5. Cek History Keuangan / Transaksi Merchant menggunakan access_token
async function handleFinanceHistory(req, res) {
  const src = Object.assign({}, req.query || {}, req.body || {});
  const authHeader = req.headers['authorization'] || '';
  const bearerFromHeader = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : null;
  const accessToken = (src.access_token || bearerFromHeader || '').trim();
  const appVersion = src.app_version || DEFAULT_APP_VERSION;

  if (!accessToken) {
    return res.status(400).json({
      success: false,
      error: 'Parameter access_token (atau header Authorization: Bearer <token>) wajib diisi untuk mengecek history keuangan.'
    });
  }

  const page = src.page || '1';
  const limit = src.limit || src.per_page || '20';
  const startDate = src.start_date || src.from || '';
  const endDate = src.end_date || src.to || '';
  const merchantId = src.merchant_id || '';

  // Daftar kandidat endpoint riwayat transaksi/keuangan yang dapat diuji berurutan jika diperlukan
  const candidateEndpoints = [];
  if (src.endpoint) {
    candidateEndpoints.push(String(src.endpoint));
  } else {
    const queryParts = ['page=' + encodeURIComponent(page), 'limit=' + encodeURIComponent(limit)];
    if (startDate) queryParts.push('start_date=' + encodeURIComponent(startDate));
    if (endDate) queryParts.push('end_date=' + encodeURIComponent(endDate));
    if (merchantId) queryParts.push('merchant_id=' + encodeURIComponent(merchantId));
    const qs = '?' + queryParts.join('&');

    candidateEndpoints.push('/v1/transactions' + qs);
    candidateEndpoints.push('/v1/settlements' + qs);
    candidateEndpoints.push('/v1/payouts' + qs);
  }

  const attempts = [];
  for (let i = 0; i < candidateEndpoints.length; i++) {
    const ep = candidateEndpoints[i];
    try {
      const result = await getGobizJson(ep, accessToken, { appVersion });
      attempts.push({
        endpoint: result.url,
        status: result.status,
        ok: result.ok
      });

      if (result.ok) {
        return res.status(200).json({
          success: true,
          http_status: result.status,
          matched_endpoint: result.url,
          filters: {
            page: page,
            limit: limit,
            start_date: startDate || null,
            end_date: endDate || null,
            merchant_id: merchantId || null
          },
          data: result.data,
          attempts: attempts
        });
      }

      if (result.status === 401 || result.status === 403) {
        return res.status(result.status).json({
          success: false,
          http_status: result.status,
          error: 'Access token tidak valid atau sudah kedaluwarsa. Silakan refresh token terlebih dahulu.',
          matched_endpoint: result.url,
          data: result.data,
          attempts: attempts
        });
      }
    } catch (err) {
      attempts.push({
        endpoint: ep,
        error: err.message
      });
    }
  }

  return res.status(502).json({
    success: false,
    error: 'Tidak ada endpoint riwayat keuangan yang merespons sukses (2xx). Anda dapat menyertakan parameter endpoint spesifik sesuai endpoint portal Anda.',
    attempts: attempts
  });
}

app.post('/api/finance/history', handleFinanceHistory);
app.get('/api/finance/history', handleFinanceHistory);

// 6. Generator QRIS Statis menjadi QRIS Dinamis Bernominal
function handleQrisDynamic(req, res) {
  const src = Object.assign({}, req.query || {}, req.body || {});
  try {
    const converted = convertStaticQrisToDynamic({
      qr_string: src.qr_string || src.qris || src.qr,
      amount: src.amount || src.nominal,
      fee_type: src.fee_type,
      fee_value: src.fee_value
    });

    return res.status(200).json({
      success: true,
      dynamic_qr_string: converted.dynamic_qr_string,
      amount: converted.amount,
      crc16: converted.crc16,
      original_qr_string: converted.original_qr_string,
      parsed_tags: converted.parsed_tags
    });
  } catch (err) {
    return res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.post('/api/qris/dynamic', handleQrisDynamic);
app.get('/api/qris/dynamic', handleQrisDynamic);

// Fallback halaman utama untuk deployment Vercel
app.get('*', function (req, res) {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, function () {
    console.log('Server berjalan di http://localhost:' + port);
  });
}

module.exports = app;
