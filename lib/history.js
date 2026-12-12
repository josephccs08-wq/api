const crypto = require('crypto');
const { DEFAULT_APP_VERSION, buildGobizHeaders, rawRequest } = require('./token');

const HISTORY_ENDPOINT = 'https://api.gobiz.co.id/journals/search';

function normalizeToken(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return '';
  return accessToken.trim().replace(/^Bearer\s+/i, '');
}

/**
 * Hapus 2 nol dari belakang, lalu format titik ribuan dan koma desimal ",00".
 * Contoh: 200000 -> "2.000,00"
 */
function formatAmountDropTwoZeros(value) {
  if (value === null || value === undefined || value === '') return '0,00';
  const digits = String(value).replace(/[^0-9-]/g, '');
  if (!digits || digits === '-') return '0,00';

  const isNegative = digits.startsWith('-');
  const absDigits = digits.replace(/^-/, '');
  const trimmedStr = absDigits.length > 2 ? absDigits.slice(0, -2) : '0';
  const normalizedInt = trimmedStr.replace(/^0+(?=\d)/, '') || '0';
  const withDots = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${isNegative ? '-' : ''}${withDots},00`;
}

function formatWibDateTime(dateObj) {
  const wib = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mm = String(wib.getUTCMinutes()).padStart(2, '0');
  const ss = String(wib.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}+07:00`;
}

function resolvePeriodRange(period = '7d', customStart = '', customEnd = '') {
  const now = new Date();
  const endIso = customEnd && String(customEnd).trim()
    ? (/T\d{2}:\d{2}:\d{2}/.test(String(customEnd).trim())
      ? String(customEnd).trim()
      : `${String(customEnd).trim()}T23:59:59+07:00`)
    : formatWibDateTime(now);

  if (customStart && String(customStart).trim()) {
    const rawStart = String(customStart).trim();
    const startIso = /T\d{2}:\d{2}:\d{2}/.test(rawStart)
      ? rawStart
      : `${rawStart}T00:00:00+07:00`;
    return { period: period || 'custom', startIso, endIso };
  }

  const key = String(period || '7d').trim().toLowerCase();
  const mapDays = {
    'today': 0,
    '1d': 1,
    '7d': 7,
    '7_days': 7,
    'this_week': 7,
    '14d': 14,
    '30d': 30,
    '1m': 30,
    '1_month': 30,
    '90d': 90,
    '3m': 90
  };

  if (key === 'today') {
    const wibNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const y = wibNow.getUTCFullYear();
    const m = String(wibNow.getUTCMonth() + 1).padStart(2, '0');
    const d = String(wibNow.getUTCDate()).padStart(2, '0');
    return {
      period: 'today',
      startIso: `${y}-${m}-${d}T00:00:00+07:00`,
      endIso
    };
  }

  const days = mapDays[key] ?? (Number.isFinite(Number(key)) && Number(key) > 0 ? Number(key) : 7);
  const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    period: key,
    startIso: formatWibDateTime(startDate),
    endIso
  };
}

function buildSearchPayload({
  merchant_id = '',
  from = 0,
  size = 20,
  startIso,
  endIso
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

  clauses.push({ field: 'time', op: 'gte', value: startIso });
  clauses.push({ field: 'time', op: 'lte', value: endIso });

  return {
    from: Math.max(0, Number(from) || 0),
    size: Math.min(100, Math.max(1, Number(size) || 20)),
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
    transaction_source: tx.transaction_source || gopay.source || meta.source || null,
    qris_provider_aspi_issuer: tx.qris_provider_aspi_issuer || null,
    transaction_time: tx.transaction_time || root.time || null,
    settlement_time: tx.settlement_time || null,
    amount_raw: rawAmount,
    amount: formatAmountDropTwoZeros(rawAmount),
    currency: tx.currency || 'IDR'
  };
}

async function fetchTransactionHistory({
  access_token,
  period = '7d',
  merchant_id = '',
  from = 0,
  size = 20,
  start_time = '',
  end_time = '',
  app_version = DEFAULT_APP_VERSION
}) {
  const cleanToken = normalizeToken(access_token);
  if (!cleanToken) {
    throw new Error('token (access_token) wajib diisi.');
  }

  const range = resolvePeriodRange(period, start_time, end_time);
  const payload = buildSearchPayload({
    merchant_id,
    from,
    size,
    startIso: range.startIso,
    endIso: range.endIso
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
    period: range.period,
    date_range: {
      start_time: range.startIso,
      end_time: range.endIso
    },
    from: payload.from,
    size: payload.size,
    total,
    count: transactions.length,
    transactions,
    error: !res.ok
      ? (res.error || (res.json && (res.json.message || res.json.error)) || `HTTP ${res.status}`)
      : null
  };
}

module.exports = {
  HISTORY_ENDPOINT,
  formatAmountDropTwoZeros,
  resolvePeriodRange,
  fetchTransactionHistory
};
