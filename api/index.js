const path = require('path');
const express = require('express');
const {
  DEFAULT_CLIENT_ID,
  DEFAULT_APP_VERSION,
  DEFAULT_ENDPOINT,
  SAVED_WINNING_METHOD,
  OAUTH2_TOKEN_ENDPOINTS,
  TOKEN_METHOD_CATALOG,
  fetchClientCredentialsToken,
  fetchAccessTokenOnly
} = require('../lib/token');
const {
  ENVIRONMENTS,
  createQrisPayment,
  checkQrisTransactionStatus
} = require('../lib/qris');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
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
    required_auth_for_payment_api: 'go_auth_client_credentials(payment:transaction:write)',
    oauth2_token_endpoints: OAUTH2_TOKEN_ENDPOINTS,
    saved_dashboard_refresh_method: SAVED_WINNING_METHOD,
    default_client_id: DEFAULT_CLIENT_ID,
    default_app_version: DEFAULT_APP_VERSION,
    default_endpoint: DEFAULT_ENDPOINT,
    environments: ENVIRONMENTS,
    token_methods: TOKEN_METHOD_CATALOG,
    qris_endpoints: {
      create_v2: 'POST {base_url}/integrations/payment/outlets/{outlet_id}/v2/transactions',
      check_v1: 'GET {base_url}/integrations/payment/outlets/{outlet_id}/v1/transactions/{id}'
    }
  });
});

async function handleOAuthClientCredentials(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const result = await fetchClientCredentialsToken({
      client_id: src.client_id,
      client_secret: src.client_secret,
      environment: src.environment || 'sandbox',
      scope: src.scope || 'payment:transaction:write payment:transaction:read',
      token_url: src.token_url || ''
    });
    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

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

async function handleCreateQris(req, res) {
  try {
    const src = req.body || {};
    const access_token = extractBearer(req, src);
    const idempotency_key = src.idempotency_key || req.headers['idempotency-key'] || '';

    const result = await createQrisPayment({
      access_token,
      outlet_id: src.outlet_id,
      environment: src.environment || 'sandbox',
      base_url: src.base_url || '',
      idempotency_key,
      order_id: src.order_id || (src.transaction_details && src.transaction_details.order_id) || '',
      gross_amount: src.gross_amount ?? (src.transaction_details && src.transaction_details.gross_amount) ?? 3000,
      currency: src.currency || (src.transaction_details && src.transaction_details.currency) || 'IDR',
      item_details: src.item_details || null,
      customer_details: src.customer_details || null,
      metadata: src.metadata || {}
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

async function handleCheckQris(req, res) {
  try {
    const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
    const access_token = extractBearer(req, src);

    const result = await checkQrisTransactionStatus({
      access_token,
      outlet_id: src.outlet_id,
      transaction_id: src.transaction_id || src.id,
      environment: src.environment || 'sandbox',
      base_url: src.base_url || ''
    });

    res.status(result.success ? 200 : result.http_status || 400).json(result);
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err.message
    });
  }
}

app.post('/api/oauth/token', handleOAuthClientCredentials);
app.get('/api/oauth/token', handleOAuthClientCredentials);

app.post('/api/token', handleTokenRequest);
app.get('/api/token', handleTokenRequest);
app.post('/api/token/refresh', handleTokenRequest);

app.post('/api/qris/create', handleCreateQris);
app.post('/api/qris/status', handleCheckQris);
app.get('/api/qris/status', handleCheckQris);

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
