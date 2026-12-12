const path = require('path');
const express = require('express');
const {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  SAVED_WINNING_METHOD,
  fetchAccessTokenOnly
} = require('../lib/token');
const {
  HISTORY_ENDPOINT,
  formatAmountDropTwoZeros,
  fetchTransactionHistory
} = require('../lib/history');
const { generateDynamicQris } = require('../lib/qris');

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

function extractBearer(req, src) {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return src.access_token || src.token || bearerToken;
}

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    version: '9.0.0',
    endpoints: {
      refresh_token: 'POST /api/token',
      history: 'GET|POST /api/transactions/history',
      qris_generate: 'POST /api/qris/generate'
    }
  });
});

async function handleTokenRequest(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const result = await fetchAccessTokenOnly({
      refresh_token: src.refresh_token || src.token,
      client_id: src.client_id || DEFAULT_CLIENT_ID,
      app_version: src.app_version || DEFAULT_APP_VERSION
    });
    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

async function handleHistoryRequest(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const access_token = extractBearer(req, src);

    const result = await fetchTransactionHistory({
      access_token,
      period: src.period || src.range || '7d',
      merchant_id: src.merchant_id || src.outlet_id || '',
      from: src.from ?? 0,
      size: src.size ?? 20,
      start_time: src.start_time || '',
      end_time: src.end_time || '',
      app_version: src.app_version || DEFAULT_APP_VERSION
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

function handleQrisGenerate(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const result = generateDynamicQris({
      qr_string: src.qr_string || src.qr || src.qris,
      amount: src.amount || src.nominal,
      tip_or_fee: src.tip_or_fee || src.fee || ''
    });
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
}

app.post('/api/token', handleTokenRequest);
app.get('/api/token', handleTokenRequest);

app.post('/api/transactions/history', handleHistoryRequest);
app.get('/api/transactions/history', handleHistoryRequest);

app.post('/api/qris/generate', handleQrisGenerate);
app.get('/api/qris/generate', handleQrisGenerate);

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
