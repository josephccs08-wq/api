const path = require('path');
const express = require('express');
const {
  GOBIZ_CONFIG,
  requestOtp,
  verifyOtp,
  refreshAccessToken,
  checkAccessToken,
  getTransactionHistory
} = require('../lib/gobiz');
const { convertStaticToDynamicQris } = require('../lib/qris');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');

// Middleware CORS
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(publicDir));

// GET /api/health
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'gobiz-qris-neo-brutalist-api',
    version: GOBIZ_CONFIG.version,
    client_id: GOBIZ_CONFIG.client_id,
    app_version: GOBIZ_CONFIG.app_version,
    timestamp: new Date().toISOString()
  });
});

// POST /api/auth/otp/request
app.post('/api/auth/otp/request', async (req, res) => {
  try {
    const { phone_number, phone, country_code, client_id } = req.body || {};
    const targetPhone = phone_number || phone;
    const result = await requestOtp({
      phone_number: targetPhone,
      country_code: country_code || '62',
      client_id: client_id || GOBIZ_CONFIG.client_id
    });

    const statusCode = result.success ? 200 : result.http_status || 400;
    res.status(statusCode).json(result);
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// POST /api/auth/otp/verify
app.post('/api/auth/otp/verify', async (req, res) => {
  try {
    const { otp_token, otp, code, client_id } = req.body || {};
    const result = await verifyOtp({
      otp_token,
      otp: otp || code,
      client_id: client_id || GOBIZ_CONFIG.client_id
    });

    const statusCode = result.success ? 200 : result.http_status || 400;
    res.status(statusCode).json(result);
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// POST /api/auth/check-token
app.post('/api/auth/check-token', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = (req.body && (req.body.access_token || req.body.token)) || bearerToken;
    const probeRemote = req.body?.probe_remote !== false;

    const result = await checkAccessToken(token, probeRemote);
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      can_use: false,
      error: error.message
    });
  }
});

// POST /api/auth/refresh
app.post('/api/auth/refresh', async (req, res) => {
  try {
    const { refresh_token, token, client_id } = req.body || {};
    const result = await refreshAccessToken({
      refresh_token: refresh_token || token,
      client_id: client_id || GOBIZ_CONFIG.client_id
    });

    const statusCode = result.success ? 200 : result.http_status || 400;
    res.status(statusCode).json(result);
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// GET & POST /api/transactions/history
async function handleTransactionsHistory(req, res) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});

    const accessToken = src.access_token || src.token || bearerToken || '';
    const dateRange = src.date_range || GOBIZ_CONFIG.default_date_range;
    const rsc = src._rsc || GOBIZ_CONFIG.default_rsc;
    const cookie = src.cookie || '';

    const result = await getTransactionHistory({
      access_token: accessToken,
      date_range: dateRange,
      _rsc: rsc,
      cookie
    });

    res.status(result.success ? 200 : result.http_status || 502).json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
      transactions: [],
      summary: {
        total_transactions: 0,
        total_gross_amount: 0,
        total_merchant_share: 0,
        currency: 'IDR'
      }
    });
  }
}

app.get('/api/transactions/history', handleTransactionsHistory);
app.post('/api/transactions/history', handleTransactionsHistory);

// GET & POST /api/qris/nominal
function handleQrisNominal(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const qrString = src.qr_string || src.qris || src.qr;
    const amount = src.amount !== undefined ? src.amount : src.nominal;
    const feeType = src.fee_type || null;
    const feeValue = src.fee_value !== undefined ? src.fee_value : null;

    const converted = convertStaticToDynamicQris({
      qr_string: qrString,
      amount,
      fee_type: feeType,
      fee_value: feeValue
    });

    res.json({
      success: true,
      ...converted
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
}

app.get('/api/qris/nominal', handleQrisNominal);
app.post('/api/qris/nominal', handleQrisNominal);

// Fallback SPA ke public/index.html untuk rute non-API
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Jalankan server lokal jika dieksekusi langsung (bukan di-import oleh Vercel runtime)
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`[v${GOBIZ_CONFIG.version}] GoBiz + QRIS API berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
