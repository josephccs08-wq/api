/**
 * Konversi QRIS Statis Manual (EMVCo TLV) menjadi QRIS Dinamis Bernominal
 * - Mengubah tag 01 menjadi "12" (dinamis)
 * - Menyisipkan tag 54 (nominal)
 * - Menghitung ulang checksum CRC16-CCITT (tag 6304)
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

function tlv(tag, value) {
  const s = String(value);
  const len = String(s.length).padStart(2, '0');
  return `${tag}${len}${s}`;
}

function parseTlv(qrString) {
  if (!qrString || typeof qrString !== 'string') {
    throw new Error('QRIS manual wajib diisi.');
  }
  const raw = qrString.trim();
  const items = [];
  let pos = 0;

  while (pos < raw.length) {
    if (pos + 4 > raw.length) {
      throw new Error(`Format EMVCo TLV tidak lengkap di posisi ${pos}.`);
    }
    const tag = raw.slice(pos, pos + 2);
    const lenStr = raw.slice(pos + 2, pos + 4);
    if (!/^\d{2}$/.test(lenStr)) {
      throw new Error(`Panjang TLV tidak valid pada tag ${tag}.`);
    }
    const length = parseInt(lenStr, 10);
    const start = pos + 4;
    const end = start + length;
    if (end > raw.length) {
      throw new Error(`Data TLV tag ${tag} melebihi panjang string.`);
    }
    items.push({ tag, value: raw.slice(start, end) });
    pos = end;
  }

  return items;
}

function normalizeNominal(rawNominal) {
  if (rawNominal === undefined || rawNominal === null || String(rawNominal).trim() === '') {
    throw new Error('Nominal wajib diisi.');
  }
  const num = Number(String(rawNominal).replace(/[^\d.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Nominal harus berupa angka lebih dari 0.');
  }
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function makeDynamicQris({ qr_string, amount }) {
  const tags = parseTlv(qr_string);
  const nominal = normalizeNominal(amount);

  // Buang tag 54 (amount lama) dan tag 63 (CRC lama)
  const withoutAmountAndCrc = tags.filter((t) => t.tag !== '54' && t.tag !== '63');

  let found01 = false;
  const updated = withoutAmountAndCrc.map((t) => {
    if (t.tag === '01') {
      found01 = true;
      return { tag: '01', value: '12' };
    }
    return t;
  });

  if (!found01) {
    updated.unshift({ tag: '01', value: '12' });
  }

  // Sisipkan tag 54 sebelum tag 58 (Country Code) atau di akhir
  const tag54 = { tag: '54', value: nominal };
  const idx58 = updated.findIndex((t) => t.tag === '58');
  if (idx58 >= 0) {
    updated.splice(idx58, 0, tag54);
  } else {
    updated.push(tag54);
  }

  const base = updated.map((t) => tlv(t.tag, t.value)).join('');
  const withCrcPrefix = `${base}6304`;
  const crc16 = crc16Ccitt(withCrcPrefix);
  const qris_dynamic = `${withCrcPrefix}${crc16}`;

  const merchantTag59 = updated.find((t) => t.tag === '59');
  const cityTag60 = updated.find((t) => t.tag === '60');

  return {
    qris_dynamic,
    amount: nominal,
    crc16,
    merchant_name: merchantTag59 ? merchantTag59.value : null,
    merchant_city: cityTag60 ? cityTag60.value : null
  };
}

module.exports = {
  crc16Ccitt,
  parseTlv,
  makeDynamicQris
};
