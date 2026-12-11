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
  HISTORY_METHOD_CATALOG,
  checkTransactionHistory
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

app.get('/api/methods', (req, res) => {
  res.json({
    success: true,
    saved_winning_method: SAVED_WINNING_METHOD,
    default_client_id: DEFAULT_CLIENT_ID,
    default_app_version: DEFAULT_APP_VERSION,
    default_endpoint: DEFAULT_ENDPOINT,
    token_methods: [
      ...TOKEN_METHOD_CATALOG,
      { id: 'auto_all', short_name: 'Auto (Stop di Sukses Pertama)', label: '4. [Otomatis] Jalankan Berurutan & Berhenti Saat Berhasil', url: 'ALL' },
      { id: 'compare_all', short_name: 'Uji Semua Metode Token', label: '5. [Diagnostik] Uji Semua Metode Token', url: 'ALL' }
    ],
    history_methods: [
      ...HISTORY_METHOD_CATALOG,
      { id: 'auto_all', short_name: 'Auto History (Stop di Sukses Pertama)', label: '8. [Otomatis] Cek Berurutan & Berhenti Saat Berhasil', http_method: 'MULTI', url: 'ALL' },
      { id: 'compare_all', short_name: 'Uji Semua Metode History', label: '9. [Diagnostik] Uji Semua Metode History & Tampilkan Mana Yang Berhasil', http_method: 'MULTI', url: 'ALL' }
    ]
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
    const stop_on_first_success =
      typeof src.stop_on_first_success === 'boolean'
        ? src.stop_on_first_success
        : method !== 'compare_all';

    const result = await fetchAccessTokenOnly({
      refresh_token,
      client_id,
      app_version,
      method,
      stop_on_first_success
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
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const access_token = src.access_token || src.token || bearerToken;
    const method = src.method || 'compare_all';
    const stop_on_first_success =
      typeof src.stop_on_first_success === 'boolean'
        ? src.stop_on_first_success
        : method === 'auto_all';

    const result = await checkTransactionHistory({
      access_token,
      app_version: src.app_version || DEFAULT_APP_VERSION,
      method,
      stop_on_first_success,
      endpoint_override: src.endpoint || src.url || '',
      http_method: src.http_method || 'auto',
      payload_override: src.payload || null,
      merchant_id: src.merchant_id || '',
      limit: src.limit || 20,
      page: src.page || 1,
      date_from: src.date_from || src.from || '',
      date_to: src.date_to || src.to || ''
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
app.post('/api/gobiz', handleTokenRequest);

app.post('/api/transactions/history', handleHistoryRequest);
app.get('/api/transactions/history', handleHistoryRequest);
app.post('/api/history', handleHistoryRequest);
app.get('/api/history', handleHistoryRequest);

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
