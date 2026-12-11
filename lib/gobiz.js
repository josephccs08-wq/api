const GOBIZ_CONFIG = {
  version: '1.6.0',
  client_id: 'go-biz-web-new',
  app_version: 'platform-v3.131.0-93e290ae',
  auth_token_url: 'https://api.gobiz.co.id/goid/token',
  transactions_url: 'https://portal.gofoodmerchant.co.id/id/transactions',
  default_date_range: 'this_week',
  default_rsc: 'Nf-M3sEPUGA4gpLy',
  timeout_ms: 15000
};

async function fetchTextWithTimeout(url, options = {}, timeoutMs = GOBIZ_CONFIG.timeout_ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      ok: res.ok,
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      text,
      json
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Request timeout setelah ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Refresh access_token hanya dengan refresh_token + client_id default "go-biz-web-new".
 */
async function refreshTokenOnly({ refresh_token, client_id }) {
  if (!refresh_token || typeof refresh_token !== 'string' || !refresh_token.trim()) {
    throw new Error('refresh_token wajib diisi.');
  }

  const payload = {
    client_id: (client_id && String(client_id).trim()) || GOBIZ_CONFIG.client_id,
    grant_type: 'refresh_token',
    refresh_token: refresh_token.trim()
  };

  const res = await fetchTextWithTimeout(GOBIZ_CONFIG.auth_token_url, {
    method: 'POST',
    headers: {
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
      'User-Agent': `Mozilla/5.0 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
      'X-App-Version': GOBIZ_CONFIG.app_version,
      'Origin': 'https://portal.gofoodmerchant.co.id',
      'Referer': 'https://portal.gofoodmerchant.co.id/'
    },
    body: JSON.stringify(payload)
  });

  const accessToken =
    res.json?.access_token ||
    res.json?.data?.access_token ||
    null;

  const nextRefreshToken =
    res.json?.refresh_token ||
    res.json?.data?.refresh_token ||
    refresh_token.trim();

  return {
    success: res.ok && Boolean(accessToken),
    http_status: res.status,
    client_id: payload.client_id,
    access_token: accessToken,
    refresh_token: nextRefreshToken,
    raw: res.json || res.text
  };
}

function toNum(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[^\d.-]/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function extractTransactions(rawText, parsedJson) {
  const found = [];

  const scan = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (
          item &&
          typeof item === 'object' &&
          ('gross_amount' in item || 'merchant_share' in item || 'order_id' in item || 'transaction_id' in item || 'amount' in item)
        ) {
          found.push(item);
        } else {
          scan(item);
        }
      }
      return;
    }
    if (typeof node === 'object') {
      if (Array.isArray(node.transactions)) found.push(...node.transactions);
      if (Array.isArray(node.items)) found.push(...node.items);
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') scan(val);
      }
    }
  };

  if (parsedJson) {
    scan(parsedJson);
  }

  if (found.length === 0 && typeof rawText === 'string' && rawText.trim()) {
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const after = line.slice(idx + 1).trim();
        if (after.startsWith('{') || after.startsWith('[')) {
          try {
            scan(JSON.parse(after));
          } catch {
            // abaikan chunk non-JSON
          }
        }
      }
    }
  }

  const seen = new Set();
  const transactions = [];
  for (let i = 0; i < found.length; i++) {
    const item = found[i];
    const id = item.order_id || item.transaction_id || item.id || `trx_${i + 1}`;
    const gross_amount = toNum(item.gross_amount ?? item.total_amount ?? item.amount ?? 0);
    const merchant_share = toNum(item.merchant_share ?? item.net_amount ?? item.payout_amount ?? gross_amount);
    const timestamp = item.created_at || item.transaction_time || item.timestamp || item.date || null;
    const status = item.status || item.transaction_status || 'UNKNOWN';
    const payment_method = item.payment_method || item.payment_type || item.channel || 'QRIS/GOBIZ';

    const key = `${id}|${timestamp || ''}|${gross_amount}`;
    if (!seen.has(key)) {
      seen.add(key);
      transactions.push({
        id,
        timestamp,
        payment_method,
        status,
        gross_amount,
        merchant_share
      });
    }
  }

  const total_transactions = transactions.length;
  const total_gross_amount = transactions.reduce((sum, t) => sum + t.gross_amount, 0);
  const total_merchant_share = transactions.reduce((sum, t) => sum + t.merchant_share, 0);

  return {
    transactions,
    summary: {
      total_transactions,
      total_gross_amount,
      total_merchant_share,
      currency: 'IDR'
    }
  };
}

/**
 * Membaca history transaksi dari https://portal.gofoodmerchant.co.id/id/transactions
 * menggunakan access_token.
 */
async function readTransactionHistory({ access_token, date_range, _rsc, cookie }) {
  if (!access_token || typeof access_token !== 'string' || !access_token.trim()) {
    throw new Error('access_token wajib diisi untuk membaca history transaksi.');
  }

  const token = access_token.trim();
  const range = (date_range && String(date_range).trim()) || GOBIZ_CONFIG.default_date_range;
  const rsc = (_rsc && String(_rsc).trim()) || GOBIZ_CONFIG.default_rsc;

  const url = new URL(GOBIZ_CONFIG.transactions_url);
  url.searchParams.set('date_range', range);
  if (rsc) {
    url.searchParams.set('_rsc', rsc);
  }

  const cookieParts = [`go_biz_token=${token}`];
  if (cookie && String(cookie).trim()) {
    cookieParts.push(String(cookie).trim().replace(/;+$/, ''));
  }

  const res = await fetchTextWithTimeout(url.toString(), {
    method: 'GET',
    headers: {
      'Accept': 'text/x-component, application/json, text/plain, */*',
      'Authorization': `Bearer ${token}`,
      'Cookie': cookieParts.join('; '),
      'User-Agent': `Mozilla/5.0 GoBizWeb/${GOBIZ_CONFIG.app_version}`,
      'X-App-Version': GOBIZ_CONFIG.app_version,
      'RSC': '1',
      'Origin': 'https://portal.gofoodmerchant.co.id',
      'Referer': 'https://portal.gofoodmerchant.co.id/id/transactions'
    }
  });

  const parsed = extractTransactions(res.text, res.json);

  return {
    success: res.ok,
    http_status: res.status,
    portal_url: url.toString(),
    date_range: range,
    _rsc: rsc,
    transactions: parsed.transactions,
    summary: parsed.summary,
    raw_preview: parsed.transactions.length === 0 ? res.text.slice(0, 600) : undefined
  };
}

module.exports = {
  GOBIZ_CONFIG,
  refreshTokenOnly,
  readTransactionHistory
};
