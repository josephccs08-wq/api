const path = require('path');
const express = require('express');
const {
  GOBIZ_CONFIG,
  refreshTokenMultiMethod,
  readTransactionHistoryMultiMethod
} = require('../lib/gobiz');
const { makeDynamicQris } = require('../lib/qris');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(publicDir));

// 1. Refresh akses token (multi-metode: JSON, form-urlencoded, endpoint alternatif, client_id default go-biz-web-new)
app.post('/api/token/refresh', async (req, res) => {
  try {
    const body = req.body || {};
    const refresh_token = body.refresh_token || body.token;
    const client_id = body.client_id || GOBIZ_CONFIG.client_id;

    const result = await refreshTokenMultiMethod({ refresh_token, client_id });
    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
});

// 2. Baca history transaksi (multi-strategi: portal RSC, HTML/JSON, cookie, API v1/merchant)
async function handleHistory(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    const access_token = src.access_token || src.token || bearer;
    const date_range = src.date_range || GOBIZ_CONFIG.default_date_range;
    const _rsc = src._rsc || GOBIZ_CONFIG.default_rsc;
    const cookie = src.cookie || '';

    const result = await readTransactionHistoryMultiMethod({
      access_token,
      date_range,
      _rsc,
      cookie
    });

    res.status(result.success ? 200 : result.http_status || 502).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.get('/api/transactions/history', handleHistory);
app.post('/api/transactions/history', handleHistory);

// 3. Buat QRIS manual menjadi bernominal
function handleQrisNominal(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const qr_string = src.qr_string || src.qris || src.qr;
    const amount = src.amount !== undefined ? src.amount : src.nominal;

    const result = makeDynamicQris({ qr_string, amount });
    res.json({
      success: true,
      ...result
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.get('/api/qris/nominal', handleQrisNominal);
app.post('/api/qris/nominal', handleQrisNominal);

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
