const path = require('path');
const express = require('express');
const {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  SAVED_WINNING_METHOD,
  TOKEN_METHOD_CATALOG,
  fetchAccessTokenOnly
} = require('../lib/token');
const {
  HISTORY_ENDPOINT,
  formatAmountCommaFromBack,
  fetchTransactionHistory
} = require('../lib/history');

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

app.get('/api/methods', (req, res) => {
  res.json({
    success: true,
    saved_winning_method: SAVED_WINNING_METHOD,
    default_client_id: DEFAULT_CLIENT_ID,
    default_app_version: DEFAULT_APP_VERSION,
    default_endpoint: DEFAULT_ENDPOINT,
    history_endpoint: HISTORY_ENDPOINT,
    token_methods: TOKEN_METHOD_CATALOG
  });
});

async function handleTokenRequest(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const nestedData = src.payload && typeof src.payload === 'object' ? src.payload : src;
    const refresh_token =
      src.refresh_token ||
      nestedData.refresh_token ||
      (nestedData.data && nestedData.data.refresh_token) ||
      src.token;
    const client_id =
      src.client_id ||
      nestedData.client_id ||
      DEFAULT_CLIENT_ID;
    const app_version =
      src.app_version ||
      nestedData.app_version ||
      DEFAULT_APP_VERSION;
    const method = src.method || SAVED_WINNING_METHOD;

    const result = await fetchAccessTokenOnly({
      refresh_token,
      client_id,
      app_version,
      method,
      stop_on_first_success: method === 'auto_all'
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

async function handleHistoryRequest(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const access_token = extractBearer(req, src);

    const result = await fetchTransactionHistory({
      access_token,
      merchant_id: src.merchant_id || src.outlet_id || '',
      from: src.from ?? 0,
      size: src.size ?? 10,
      start_time: src.start_time || '',
      end_time: src.end_time || '',
      order_id: src.order_id || '',
      transaction_status: src.transaction_status || '',
      app_version: src.app_version || DEFAULT_APP_VERSION
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.post('/api/token', handleTokenRequest);
app.get('/api/token', handleTokenRequest);
app.post('/api/token/refresh', handleTokenRequest);

app.post('/api/transactions/history', handleHistoryRequest);
app.get('/api/transactions/history', handleHistoryRequest);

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
