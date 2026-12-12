const QRCode = require('qrcode');

const ALL_UPLOAD_PROVIDERS = [
  'litterbox',
  'catbox',
  'tmpfiles',
  '0x0',
  'filebin',
  'uguu'
];

function crc16Ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function formatTlv(tag, value) {
  const val = String(value);
  const len = String(val.length).padStart(2, '0');
  return `${tag}${len}${val}`;
}

function parseEmvTlv(qrString) {
  const clean = String(qrString || '').trim();
  const items = [];
  let idx = 0;

  while (idx < clean.length) {
    if (idx + 4 > clean.length) {
      throw new Error('Format string QRIS tidak valid (TLV terpotong).');
    }
    const tag = clean.slice(idx, idx + 2);
    const len = parseInt(clean.slice(idx + 2, idx + 4), 10);
    if (Number.isNaN(len) || len < 0 || idx + 4 + len > clean.length) {
      throw new Error(`Panjang data TLV tidak valid pada tag ${tag}.`);
    }
    const value = clean.slice(idx + 4, idx + 4 + len);
    items.push({ tag, value });
    idx += 4 + len;
  }

  return items;
}

function normalizeNominal(amount) {
  if (amount === null || amount === undefined) {
    throw new Error('Nominal (amount) wajib diisi.');
  }
  const raw = String(amount).trim().replace(/[^0-9.]/g, '');
  if (!raw) {
    throw new Error('Nominal (amount) tidak valid.');
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0 || !Number.isInteger(num)) {
    throw new Error('Nominal (amount) harus berupa bilangan bulat lebih besar dari 0.');
  }
  return String(num);
}

function buildDynamicQrisString({ qr_string, amount, tip_or_fee = '' }) {
  if (!qr_string || typeof qr_string !== 'string' || !qr_string.trim()) {
    throw new Error('qr_string wajib diisi.');
  }

  const nominalStr = normalizeNominal(amount);
  const items = parseEmvTlv(qr_string.trim());

  const filtered = items.filter((item) => !['01', '54', '63'].includes(item.tag));
  const poiDynamic = { tag: '01', value: '12' };
  const amountTlv = { tag: '54', value: nominalStr };

  const rebuilt = [];
  let insertedPoi = false;
  let insertedAmount = false;

  for (const item of filtered) {
    if (!insertedPoi && item.tag > '01') {
      rebuilt.push(poiDynamic);
      insertedPoi = true;
    }
    if (!insertedAmount && item.tag > '54') {
      rebuilt.push(amountTlv);
      insertedAmount = true;
    }
    rebuilt.push(item);
  }

  if (!insertedPoi) rebuilt.push(poiDynamic);
  if (!insertedAmount) rebuilt.push(amountTlv);

  if (tip_or_fee && String(tip_or_fee).trim()) {
    const feeClean = normalizeNominal(tip_or_fee);
    rebuilt.push({ tag: '55', value: '02' });
    rebuilt.push({ tag: '56', value: feeClean });
  }

  const bodyWithoutCrc = rebuilt.map((it) => formatTlv(it.tag, it.value)).join('') + '6304';
  const crc = crc16Ccitt(bodyWithoutCrc);
  const dynamicQrString = `${bodyWithoutCrc}${crc}`;

  return {
    amount: nominalStr,
    crc16: crc,
    qr_dynamic: dynamicQrString,
    length: dynamicQrString.length
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function uploadSingleProvider(providerKey, pngBuffer, filename) {
  const key = String(providerKey || '').toLowerCase().trim();

  if (key === 'litterbox') {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('time', '24h');
    form.append('fileToUpload', new Blob([pngBuffer], { type: 'image/png' }), filename);
    const res = await fetchWithTimeout('https://litterbox.catbox.moe/resources/internals/api.php', {
      method: 'POST',
      body: form
    });
    const text = (await res.text()).trim();
    if (res.ok && /^https?:\/\//i.test(text)) {
      return { ok: true, provider: 'litterbox.catbox.moe', url: text };
    }
    throw new Error(text || `HTTP ${res.status}`);
  }

  if (key === 'catbox') {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', new Blob([pngBuffer], { type: 'image/png' }), filename);
    const res = await fetchWithTimeout('https://catbox.moe/user/api.php', {
      method: 'POST',
      body: form
    });
    const text = (await res.text()).trim();
    if (res.ok && /^https?:\/\//i.test(text)) {
      return { ok: true, provider: 'catbox.moe', url: text };
    }
    throw new Error(text || `HTTP ${res.status}`);
  }

  if (key === 'tmpfiles') {
    const form = new FormData();
    form.append('file', new Blob([pngBuffer], { type: 'image/png' }), filename);
    const res = await fetchWithTimeout('https://tmpfiles.org/api/v1/upload', {
      method: 'POST',
      body: form
    });
    const json = await res.json().catch(() => null);
    const pageUrl = json && json.data && json.data.url ? String(json.data.url) : '';
    if (res.ok && pageUrl) {
      const directUrl = pageUrl.includes('/dl/')
        ? pageUrl
        : pageUrl.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
      return { ok: true, provider: 'tmpfiles.org', url: directUrl, page_url: pageUrl };
    }
    throw new Error(`HTTP ${res.status}`);
  }

  if (key === '0x0') {
    const form = new FormData();
    form.append('file', new Blob([pngBuffer], { type: 'image/png' }), filename);
    const res = await fetchWithTimeout('https://0x0.st', {
      method: 'POST',
      headers: { 'User-Agent': 'GoBizQRISStudio/9.3' },
      body: form
    });
    const text = (await res.text()).trim();
    if (res.ok && /^https?:\/\//i.test(text)) {
      return { ok: true, provider: '0x0.st', url: text };
    }
    throw new Error(text || `HTTP ${res.status}`);
  }

  if (key === 'filebin') {
    const binId = `qris-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const uploadUrl = `https://filebin.net/${binId}/${encodeURIComponent(filename)}`;
    const res = await fetchWithTimeout(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'image/png',
        'accept': 'application/json'
      },
      body: pngBuffer
    });
    if (res.ok) {
      return { ok: true, provider: 'filebin.net', url: uploadUrl };
    }
    throw new Error(`HTTP ${res.status}`);
  }

  if (key === 'uguu') {
    const form = new FormData();
    form.append('files[]', new Blob([pngBuffer], { type: 'image/png' }), filename);
    const res = await fetchWithTimeout('https://uguu.se/upload.php', {
      method: 'POST',
      body: form
    });
    const json = await res.json().catch(() => null);
    const fileUrl = json && Array.isArray(json.files) && json.files[0] && json.files[0].url
      ? String(json.files[0].url).trim()
      : '';
    if (res.ok && fileUrl) {
      return { ok: true, provider: 'uguu.se', url: fileUrl };
    }
    throw new Error(`HTTP ${res.status}`);
  }

  throw new Error(`Provider upload tidak dikenal: ${providerKey}`);
}

async function uploadQrPngToUrl(pngBuffer, filename = 'qris-nominal.png', preferredOrder = null) {
  let orderedProviders = [...ALL_UPLOAD_PROVIDERS];
  if (Array.isArray(preferredOrder) && preferredOrder.length > 0) {
    const cleanPref = preferredOrder.map((p) => String(p).toLowerCase().trim()).filter(Boolean);
    const remaining = ALL_UPLOAD_PROVIDERS.filter((p) => !cleanPref.includes(p));
    orderedProviders = [...cleanPref, ...remaining];
  } else if (typeof preferredOrder === 'string' && preferredOrder.trim()) {
    const first = preferredOrder.toLowerCase().trim();
    if (ALL_UPLOAD_PROVIDERS.includes(first)) {
      orderedProviders = [first, ...ALL_UPLOAD_PROVIDERS.filter((p) => p !== first)];
    }
  }

  const attempts = [];
  for (const prov of orderedProviders) {
    const startedAt = Date.now();
    try {
      const uploadedRes = await uploadSingleProvider(prov, pngBuffer, filename);
      attempts.push({
        provider_key: prov,
        provider: uploadedRes.provider,
        success: true,
        duration_ms: Date.now() - startedAt,
        url: uploadedRes.url
      });
      return {
        uploaded: true,
        provider: uploadedRes.provider,
        url: uploadedRes.url,
        attempts
      };
    } catch (err) {
      attempts.push({
        provider_key: prov,
        provider: prov,
        success: false,
        duration_ms: Date.now() - startedAt,
        error: err.message
      });
    }
  }

  return { uploaded: false, provider: null, url: null, attempts };
}

async function generateDynamicQris({ qr_string, amount }) {
  if (typeof qr_string !== 'string' || !qr_string.trim()) {
    throw new Error('qr_string wajib diisi dengan string QRIS yang valid.');
  }
  if (amount === undefined || amount === null || String(amount).trim() === '') {
    throw new Error('amount wajib diisi dengan nominal pembayaran.');
  }
  const cleanString = qr_string.trim();
  if (cleanString.length > 4096) {
    throw new Error('String QRIS terlalu panjang (maksimal 4096 karakter).');
  }

  // Ubah payload QRIS statis menjadi payload dinamis dengan nominal yang diminta.
  const dynamic = buildDynamicQrisString({ qr_string: cleanString, amount });
  const pngBuffer = await QRCode.toBuffer(dynamic.qr_dynamic, {
    type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 512
  });
  return {
    success: true,
    mode: 'dynamic_qris',
    amount: dynamic.amount,
    crc16: dynamic.crc16,
    length: dynamic.length,
    qr_string: dynamic.qr_dynamic,
    qr_image_data_url: `data:image/png;base64,${pngBuffer.toString('base64')}`
  };
}

module.exports = {
  ALL_UPLOAD_PROVIDERS,
  crc16Ccitt,
  parseEmvTlv,
  buildDynamicQrisString,
  uploadSingleProvider,
  uploadQrPngToUrl,
  generateDynamicQris
};