/**
 * EMVCo QRIS Generator: mengubah QRIS string statis/dinamis menjadi QRIS bernominal
 * dan menghitung ulang CRC16-CCITT (0xFFFF, poly 0x1021).
 */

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
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Nominal (amount) harus lebih besar dari 0.');
  }
  return Number.isInteger(num) ? String(num) : String(num);
}

function generateDynamicQris({ qr_string, amount, tip_or_fee = '' }) {
  if (!qr_string || typeof qr_string !== 'string' || !qr_string.trim()) {
    throw new Error('qr_string wajib diisi.');
  }

  const nominalStr = normalizeNominal(amount);
  const items = parseEmvTlv(qr_string.trim());

  // Hapus tag 01 (Point of Initiation Method), tag 54 (Transaction Amount), dan tag 63 (CRC)
  const filtered = items.filter((item) => !['01', '54', '63'].includes(item.tag));

  // Tag 01 = "12" menunjukkan QR dinamis (bisa bernominal)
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
    success: true,
    amount: nominalStr,
    crc16: crc,
    qr_dynamic: dynamicQrString,
    length: dynamicQrString.length
  };
}

module.exports = {
  crc16Ccitt,
  parseEmvTlv,
  generateDynamicQris
};
