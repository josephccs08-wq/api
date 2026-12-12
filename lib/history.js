const crypto = require('crypto');
const { DEFAULT_APP_VERSION, buildGobizHeaders, rawRequest } = require('./token');

const HISTORY_ENDPOINT = 'https://api.gobiz.co.id/journals/search';

function normalizeToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return '';
  return accessToken.trim().replace(/^Bearer\s+/i, '');
}

/**
 * Hapus 2 nol dari belakang (atau bagi 100), lalu format titik ribuan dan koma desimal ",00".
 * Contoh:
 *   200000  -> hapus 2 nol belakang -> 2000  -> "2.000,00"
 *   150000  -> hapus 2 nol belakang -> 1500  -> "1.500,00"
 *   1029600 -> hapus 2 nol belakang -> 10296 -> "10.296,00"
 */
function formatAmountDropTwoZeros(value) {
  if (value === null || value === undefined || value === '') return '0,00';
  const digits = String(value).replace(/[^0-9-]/g, '');
  if (!digits || digits === '-') return '0,00';

  const isNegative = digits.startsWith('-');
  const absDigits = digits.replace(/^-/, '');

  let trimmedStr;
  if (absDigits.length > 2) {
    trimmedStr = absDigits.slice(0, -2);
  } else {
    trimmedStr = '0';
  }

  const normalizedInt = trimmedStr.replace(/^0+(?=\d)/, '') || '0';
  const withDots = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${isNegative ? '-' : ''}${withDots},00`;
}

function toWibIso(dateInput, isEndOfDay = false) {
  if (dateInput && String(dateInput).trim()) {
    const raw = String(dateInput).trim();
    if (/T\d{2}:\d{2}:\d{2}/.test(raw)) {
      return raw;
    }
    return isEndOfDay ? `${raw}T23:59:59+07:00` : `${raw}T00:00:00+07:00`;
  }
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return isEndOfDay ? `${y}-${m}-${d}T23:59:59+07:00` : `${y}-${m}-${d}T00:00:00+07:00`;
}

function buildSearchPayload({
  merchant_id,
  from = 0,
  size = 10,
  start_time = '',
  end_time = '',
  order_id = '',
  transaction_status = ''
}) {
  const clauses = [
    {
      op: 'not',
      clauses: [
        {
          clauses: [
            {
              field: 'metadata.source',
              op: 'in',
              value: ['GOSAVE_ONLINE', 'GoSave', 'GODEALS_ONLINE']
            },
            {
              field: 'metadata.gopay.source',
              op: 'in',
              value: ['GOSAVE_ONLINE', 'GoSave', 'GODEALS_ONLINE']
            }
          ],
          op: 'or'
        }
      ]
    }
  ];

  if (merchant_id && String(merchant_id).trim()) {
    clauses.push({
      field: 'metadata.transaction.merchant_id',
      op: 'equal',
      value: String(merchant_id).trim()
    });
  }

  const gteVal = toWibIso(start_time, false);
  const lteVal = toWibIso(end_time, true);
  clauses.push({ field: 'time', op: 'gte', value: gteVal });
  clauses.push({ field: 'time', op: 'lte', value: lteVal });

  if (order_id && String(order_id).trim()) {
    clauses.push({
      field: 'metadata.transaction.order_id',
      op: 'equal',
      value: String(order_id).trim()
    });
  }

  if (transaction_status && String(transaction_status).trim()) {
    clauses.push({
      field: 'metadata.transaction.transaction_status',
      op: 'equal',
      value: String(transaction_status).trim().toUpperCase()
    });
  }

  return {
    from: Math.max(0, Number(from) || 0),
    size: Math.min(100, Math.max(1, Number(size) || 10)),
    sort: {
      time: {
        order: 'desc'
      }
    },
    included_categories: {
      incoming: ['transaction_share', 'action']
    },
    query: [
      {
        clauses,
        op: 'and'
      }
    ]
  };
}

function parseJournalItem(item) {
  const root = item && typeof item === 'object' ? item : {};
  const meta = root.metadata && typeof root.metadata === 'object' ? root.metadata : {};
  const tx = meta.transaction && typeof meta.transaction === 'object' ? meta.transaction : root;
  const gopay = meta.gopay && typeof meta.gopay === 'object' ? meta.gopay : {};

  const rawAmount =
    tx.gross_amount ??
    tx.real_gross_amount ??
    meta.amount ??
    root.amount ??
    0;

  return {
    id: tx.id || root.id || null,
    wallstreet_transaction_id: tx.wallstreet_transaction_id || gopay.wallstreet_transaction_id || null,
    merchant_id: tx.merchant_id || meta.merchant_id || null,
    order_id: tx.order_id || meta.order_id || null,
    transaction_status: tx.transaction_status || tx.status || meta.transaction_status || null,
    payment_type: tx.payment_type || meta.payment_type || null,
    channel_type: tx.channel_type || null,
    transaction_source: tx.transaction_source || gopay.source || meta.source || null,
    qris_provider_aspi_issuer: tx.qris_provider_aspi_issuer || null,
    qris_provider_retrieval_reference_number: tx.qris_provider_retrieval_reference_number || null,
    customer_first_name: tx.customer_first_name || null,
    customer_email: tx.customer_email || null,
    customer_phone: tx.customer_phone || null,
    transaction_time: tx.transaction_time || root.time || null,
    settlement_time: tx.settlement_time || null,
    amount_raw: rawAmount,
    amount: formatAmountDropTwoZeros(rawAmount),
    currency: tx.currency || 'IDR'
  };
}

/**
 * Mengecek history transaksi GoBiz menggunakan access_token:
 * POST https://api.gobiz.co.id/journals/search
 */
async function fetchTransactionHistory({
  access_token,
  merchant_id = '',
  from = 0,
  size = 10,
  start_time = '',
  end_time = '',
  order_id = '',
  transaction_status = '',
  app_version = DEFAULT_APP_VERSION
}) {
  const cleanToken = normalizeToken(access_token);
  if (!cleanToken) {
    throw new Error('access_token wajib diisi.');
  }

  const payload = buildSearchPayload({
    merchant_id,
    from,
    size,
    start_time,
    end_time,
    order_id,
    transaction_status
  });

  const headers = buildGobizHeaders({
    appVersion: (app_version && String(app_version).trim()) || DEFAULT_APP_VERSION,
    uniqueId: crypto.randomUUID(),
    accessToken: cleanToken
  });

  const startedAt = Date.now();
  const res = await rawRequest(HISTORY_ENDPOINT, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  const durationMs = Date.now() - startedAt;

  const rawJson = res.json && typeof res.json === 'object' ? res.json : {};
  const hits =
    Array.isArray(rawJson.hits) ? rawJson.hits :
    Array.isArray(rawJson.transactions) ? rawJson.transactions :
    Array.isArray(rawJson.data && rawJson.data.transactions) ? rawJson.data.transactions :
    Array.isArray(rawJson.data && rawJson.data.hits) ? rawJson.data.hits :
    [];

  const transactions = hits.map(parseJournalItem);
  const total =
    rawJson.total ??
    (rawJson.data && rawJson.data.total) ??
    transactions.length;

  return {
    success: res.ok,
    http_status: res.status,
    duration_ms: durationMs,
    endpoint_used: HISTORY_ENDPOINT,
    from: payload.from,
    size: payload.size,
    total,
    count: transactions.length,
    transactions,
    request_payload: payload,
    raw_response: res.json !== null ? res.json : res.text,
    error: !res.ok
      ? (res.error || (res.json && (res.json.message || res.json.error)) || `HTTP ${res.status}`)
      : null
  };
}

module.exports = {
  HISTORY_ENDPOINT,
  formatAmountDropTwoZeros,
  fetchTransactionHistory
};
