const path = require('path');
const express = require('express');
const { DEFAULT_CLIENT_ID, DEFAULT_APP_VERSION, fetchAccessTokenOnly } = require('../lib/token');
const { fetchTransactionHistory } = require('../lib/history');
const { generateDynamicQris } = require('../lib/qris');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(publicDir));

function input(req) { return req.method === 'POST' ? (req.body || {}) : (req.query || {}); }
function getBearer(req, src) {
  const h = req.headers.authorization || '';
  const bearer = /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : '';
  return String(src.access_token || src.token || bearer || '').trim();
}

app.get('/api/health', (_req, res) => res.json({
  success: true,
  name: 'GoBiz REST API',
  version: '10.0.0',
  defaults: { client_id: DEFAULT_CLIENT_ID, app_version: DEFAULT_APP_VERSION },
  endpoints: {
    token: { method: 'POST', path: '/api/token', required: ['refresh_token'] },
    history: { method: 'POST', path: '/api/transactions/history', required: ['access_token'], optional: ['limit'] },
    qris: { method: 'POST', path: '/api/qris/generate', required: ['qr_string', 'amount'] }
  }
}));

async function handleToken(req, res) {
  try {
    const src = input(req);
    const result = await fetchAccessTokenOnly({
      refresh_token: src.refresh_token || src.token,
      client_id: DEFAULT_CLIENT_ID,
      app_version: DEFAULT_APP_VERSION
    });
    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) { res.status(400).json({ success: false, error: err.message }); }
}

async function handleHistory(req, res) {
  try {
    const src = input(req);
    const access_token = getBearer(req, src);
    const rawLimit = src.limit ?? src.size ?? 20;
    const limit = Math.min(100, Math.max(1, Number.parseInt(rawLimit, 10) || 20));
    const result = await fetchTransactionHistory({
      access_token, period: '365d', from: 0, size: limit,
      app_version: DEFAULT_APP_VERSION
    });
    res.status(result.success ? 200 : result.http_status || 400).json({
      ...result, requested_limit: limit
    });
  } catch (err) { res.status(400).json({ success: false, error: err.message }); }
}

async function handleQris(req, res) {
  try {
    const src = input(req);
    const result = await generateDynamicQris({ qr_string: src.qr_string || src.qr || src.qris, amount: src.amount });
    res.status(200).json(result);
  } catch (err) { res.status(400).json({ success: false, error: err.message }); }
}

app.post('/api/token', handleToken);
app.get('/api/token', handleToken);
app.post('/api/transactions/history', handleHistory);
app.get('/api/transactions/history', handleHistory);
app.post('/api/qris/generate', handleQris);
app.get('/api/qris/generate', handleQris);

app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`GoBiz REST API berjalan di http://localhost:${port}`));
}
module.exports = app;
