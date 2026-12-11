const path = require('path');
const express = require('express');
const {
  DEFAULT_CLIENT_ID,
  TOKEN_METHOD_CATALOG,
  fetchAccessTokenOnly
} = require('../lib/token');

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
    default_client_id: DEFAULT_CLIENT_ID,
    methods: [
      { id: 'auto_all', label: 'Otomatis (Jalankan Semua Metode Berurutan Sampai Dapat Access Token)', url: 'ALL' },
      ...TOKEN_METHOD_CATALOG
    ]
  });
});

async function handleGetToken(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const refresh_token = src.refresh_token || src.token;
    const client_id = src.client_id || DEFAULT_CLIENT_ID;
    const method = src.method || 'auto_all';

    const result = await fetchAccessTokenOnly({
      refresh_token,
      client_id,
      method
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.post('/api/token', handleGetToken);
app.get('/api/token', handleGetToken);
app.post('/api/token/refresh', handleGetToken);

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
