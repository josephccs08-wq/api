const crypto = require('crypto');
const { rawRequest } = require('./token');

const ENVIRONMENTS = {
  sandbox: 'https://api.sandbox.gobiz.co.id',
  production: 'https://api.gobiz.co.id'
};

function generateIdempotencyKey32(customKey = '') {
  const clean = String(customKey || '').trim();
  if (clean) {
    return clean.slice(0, 32);
  }
  return crypto.randomUUID().replace(/-/g, '');
}

function normalizeToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return '';
  return accessToken.trim().replace(/^Bearer\s+/i, '');
}

function resolveBaseUrl(env = 'sandbox', baseUrlOverride = '') {
  if (baseUrlOverride && String(baseUrlOverride).trim()) {
    return String(baseUrlOverride).trim().replace(/\/+$/, '');
  }
  const key = String(env || 'sandbox').toLowerCase().trim();
  return ENVIRONMENTS[key] || ENVIRONMENTS.sandbox;
}

function buildQrisHeaders({ accessToken, idempotencyKey = null, extraHeaders = {} }) {
  const headers = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${accessToken}`,
    ...extraHeaders
  };
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  return headers;
}

function explainQrisHttpError(status, rawJson) {
  const apiMsg =
    rawJson && Array.isArray(rawJson.errors) && rawJson.errors[0]
      ? rawJson.errors[0].message
      : null;

  switch (Number(status)) {
    case 401:
      return '401 Unauthorized: Token tidak valid atau kedaluwarsa. Gunakan access_token dari go_auth_client_credentials(payment:transaction:write).';
    case 403:
      return `403 Forbidden (${apiMsg || 'Unauthorized'}): Token tidak memiliki izin/scope payment:transaction:write untuk endpoint Payment Integration (token login web go-biz-web-new tidak diizinkan). Gunakan Client ID & Client Secret OAuth2 Partner GoBiz.`;
    case 404:
      return '404 Not Found: Outlet ID tidak ditemukan atau tidak terhubung dengan Client ID integrasi Anda.';
    case 406:
      return '406 Not Acceptable: Header Accept harus application/json.';
    case 415:
      return '415 Unsupported Media Type: Header Content-Type harus application/json.';
    default:
      return apiMsg || null;
  }
}

function extractQrisFields(jsonBody) {
  if (!jsonBody || typeof jsonBody !== 'object') {
    return {
      outlet: null,
      transaction: null,
      actions: [],
      transaction_id: null,
      qris_string: null,
      qr_code_url: null,
      status: null,
      order_id: null,
      gross_amount: null
    };
  }
  const data = jsonBody.data && typeof jsonBody.data === 'object' ? jsonBody.data : jsonBody;
  const tx = data.transaction && typeof data.transaction === 'object' ? data.transaction : data;
  const outlet = data.outlet && typeof data.outlet === 'object' ? data.outlet : null;
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const qrAction = actions.find((a) => a && (a.name === 'generate-qr-code' || String(a.url || '').includes('/qr-code')));

  return {
    outlet,
    transaction: tx,
    actions,
    transaction_id: tx.id || data.id || null,
    qris_string: tx.qris_string || data.qris_string || null,
    qr_code_url: qrAction ? qrAction.url : null,
    status: tx.status || data.status || null,
    order_id: tx.order_id || data.order_id || null,
    gross_amount: tx.gross_amount ?? data.gross_amount ?? null,
    currency: tx.currency || data.currency || 'IDR',
    created_at: tx.created_at || data.created_at || null,
    settlement_at: tx.settlement_at ?? data.settlement_at ?? null
  };
}

/**
 * Membuat transaksi QRIS menggunakan:
 * POST {baseUrl}/integrations/payment/outlets/{outlet_id}/v2/transactions
 */
async function createQrisPayment({
  access_token,
  outlet_id,
  environment = 'sandbox',
  base_url = '',
  idempotency_key = '',
  order_id = '',
  gross_amount = 3000,
  currency = 'IDR',
  item_details = null,
  customer_details = null,
  metadata = {}
}) {
  const cleanToken = normalizeToken(access_token);
  if (!cleanToken) {
    throw new Error('access_token wajib diisi.');
  }
  const cleanOutletId = outlet_id ? String(outlet_id).trim() : '';
  if (!cleanOutletId) {
    throw new Error('outlet_id wajib diisi (contoh: G224877212).');
  }

  const amount = Number(gross_amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('gross_amount harus berupa angka lebih dari 0.');
  }

  const baseUrl = resolveBaseUrl(environment, base_url);
  const endpoint = `${baseUrl}/integrations/payment/outlets/${encodeURIComponent(cleanOutletId)}/v2/transactions`;
  const idemKey = generateIdempotencyKey32(idempotency_key);
  const finalOrderId = (order_id && String(order_id).trim()) || `order-${Date.now()}`;

  const defaultItems = [
    {
      id: 'SKU-000123',
      price: amount,
      quantity: 1,
      name: 'Item sample no.1',
      brand: 'sample brand',
      category: 'others',
      merchant_name: null
    }
  ];

  const defaultCustomer = {
    first_name: 'John',
    last_name: 'Doe',
    email: 'john@example.com',
    phone: '+628111000123'
  };

  const payload = {
    payment_type: 'qris',
    transaction_details: {
      order_id: finalOrderId,
      gross_amount: amount,
      currency: String(currency || 'IDR').trim() || 'IDR'
    },
    item_details: Array.isArray(item_details) && item_details.length > 0 ? item_details : defaultItems,
    customer_details: customer_details && typeof customer_details === 'object' ? customer_details : defaultCustomer,
    metadata: metadata && typeof metadata === 'object' ? metadata : {}
  };

  const headers = buildQrisHeaders({
    accessToken: cleanToken,
    idempotencyKey: idemKey
  });

  const startedAt = Date.now();
  const res = await rawRequest(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const durationMs = Date.now() - startedAt;
  const extracted = extractQrisFields(res.json);

  return {
    success: res.ok,
    environment: base_url ? 'custom' : environment,
    method_used: 'integrations_payment_v2_create_qris',
    http_method: 'POST',
    endpoint_used: endpoint,
    outlet_id: cleanOutletId,
    idempotency_key: idemKey,
    idempotency_key_length: idemKey.length,
    http_status: res.status,
    duration_ms: durationMs,
    transaction_id: extracted.transaction_id,
    order_id: extracted.order_id || finalOrderId,
    status: extracted.status,
    gross_amount: extracted.gross_amount ?? amount,
    currency: extracted.currency,
    qris_string: extracted.qris_string,
    qr_code_url: extracted.qr_code_url,
    actions: extracted.actions,
    request_payload: payload,
    raw_response: res.json !== null ? res.json : res.text,
    error: !res.ok ? (res.error || `HTTP ${res.status}`) : null,
    error_explanation: !res.ok ? explainQrisHttpError(res.status, res.json) : null
  };
}

/**
 * Mengecek detail & status transaksi QRIS menggunakan:
 * GET {baseUrl}/integrations/payment/outlets/{outlet_id}/v1/transactions/{id}
 */
async function checkQrisTransactionStatus({
  access_token,
  outlet_id,
  transaction_id,
  environment = 'sandbox',
  base_url = ''
}) {
  const cleanToken = normalizeToken(access_token);
  if (!cleanToken) {
    throw new Error('access_token wajib diisi.');
  }
  const cleanOutletId = outlet_id ? String(outlet_id).trim() : '';
  if (!cleanOutletId) {
    throw new Error('outlet_id wajib diisi (contoh: G224877212).');
  }
  const cleanTxId = transaction_id ? String(transaction_id).trim() : '';
  if (!cleanTxId) {
    throw new Error('transaction_id wajib diisi (contoh: 71839e9c-944b-40ce-bd31-8a76db666f36).');
  }

  const baseUrl = resolveBaseUrl(environment, base_url);
  const endpoint = `${baseUrl}/integrations/payment/outlets/${encodeURIComponent(cleanOutletId)}/v1/transactions/${encodeURIComponent(cleanTxId)}`;
  const headers = buildQrisHeaders({ accessToken: cleanToken });

  const startedAt = Date.now();
  const res = await rawRequest(endpoint, {
    method: 'GET',
    headers
  });
  const durationMs = Date.now() - startedAt;
  const extracted = extractQrisFields(res.json);

  return {
    success: res.ok,
    environment: base_url ? 'custom' : environment,
    method_used: 'integrations_payment_v1_get_transaction',
    http_method: 'GET',
    endpoint_used: endpoint,
    outlet_id: cleanOutletId,
    transaction_id: extracted.transaction_id || cleanTxId,
    order_id: extracted.order_id,
    status: extracted.status,
    gross_amount: extracted.gross_amount,
    currency: extracted.currency,
    created_at: extracted.created_at,
    settlement_at: extracted.settlement_at,
    qris_string: extracted.qris_string,
    qr_code_url: extracted.qr_code_url,
    actions: extracted.actions,
    http_status: res.status,
    duration_ms: durationMs,
    raw_response: res.json !== null ? res.json : res.text,
    error: !res.ok ? (res.error || `HTTP ${res.status}`) : null,
    error_explanation: !res.ok ? explainQrisHttpError(res.status, res.json) : null
  };
}

module.exports = {
  ENVIRONMENTS,
  generateIdempotencyKey32,
  createQrisPayment,
  checkQrisTransactionStatus
};
