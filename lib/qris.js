function calculateCRC16CCITT(inputStr) {
  let crc = 0xFFFF;
  for (let i = 0; i < inputStr.length; i++) {
    crc ^= inputStr.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTLV(qrString) {
  const tags = [];
  let idx = 0;
  while (idx + 4 <= qrString.length) {
    const tag = qrString.slice(idx, idx + 2);
    const lenStr = qrString.slice(idx + 2, idx + 4);
    const len = parseInt(lenStr, 10);
    if (Number.isNaN(len) || len < 0 || idx + 4 + len > qrString.length) {
      break;
    }
    const value = qrString.slice(idx + 4, idx + 4 + len);
    tags.push({ tag, length: lenStr, value });
    idx += 4 + len;
  }
  return tags;
}

function buildTLV(tag, value) {
  const valStr = String(value);
  const lenStr = String(valStr.length).padStart(2, '0');
  return tag + lenStr + valStr;
}

function normalizeAmount(amountInput) {
  if (amountInput === undefined || amountInput === null || amountInput === '') {
    throw new Error('Parameter amount (nominal) wajib diisi.');
  }
  const cleaned = String(amountInput).replace(/[^0-9.]/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Nominal amount harus berupa angka positif lebih dari 0.');
  }
  // Jika bilangan bulat, gunakan integer tanpa desimal berlebih; jika desimal, pertahankan
  if (Number.isInteger(num)) {
    return String(num);
  }
  return String(num);
}

function convertStaticQrisToDynamic(options) {
  const opts = options || {};
  const rawQr = String(opts.qr_string || '').trim();
  if (!rawQr) {
    throw new Error('Parameter qr_string wajib diisi.');
  }

  const amountStr = normalizeAmount(opts.amount);

  // Hapus CRC lama (tag 63 + panjang 04 + 4 karakter hex) jika ada di akhir
  let withoutCrc = rawQr;
  const crcIdx = withoutCrc.lastIndexOf('6304');
  if (crcIdx !== -1 && crcIdx + 8 === withoutCrc.length) {
    withoutCrc = withoutCrc.slice(0, crcIdx);
  }

  let tags = parseTLV(withoutCrc);
  if (!tags.length) {
    throw new Error('Format qr_string tidak valid / tidak dapat diparsing sebagai EMVCo TLV.');
  }

  // Ubah Point of Initiation Method (Tag 01) dari 11 (statis) menjadi 12 (dinamis)
  tags = tags.map(function (item) {
    if (item.tag === '01') {
      return { tag: '01', length: '02', value: '12' };
    }
    return item;
  });

  // Hapus tag 54 (Transaction Amount), 55 (Tip/Fee Indicator), 56 (Convenience Fee Fixed), 57 (Convenience Fee %) lama jika ada
  tags = tags.filter(function (item) {
    return item.tag !== '54' && item.tag !== '55' && item.tag !== '56' && item.tag !== '57';
  });

  const amountTag = {
    tag: '54',
    length: String(amountStr.length).padStart(2, '0'),
    value: amountStr
  };

  // Opsional biaya tambahan (fee)
  const extraTags = [];
  const feeType = opts.fee_type ? String(opts.fee_type).toUpperCase() : null;
  const feeValueRaw = opts.fee_value !== undefined && opts.fee_value !== null && opts.fee_value !== ''
    ? String(opts.fee_value).replace(/[^0-9.]/g, '')
    : null;

  if (feeType && feeValueRaw && Number(feeValueRaw) > 0) {
    if (feeType === 'PERCENT' || feeType === 'PERCENTAGE' || feeType === 'PERSEN') {
      extraTags.push({ tag: '55', length: '02', value: '03' });
      extraTags.push({ tag: '57', length: String(feeValueRaw.length).padStart(2, '0'), value: feeValueRaw });
    } else {
      extraTags.push({ tag: '55', length: '02', value: '02' });
      extraTags.push({ tag: '56', length: String(feeValueRaw.length).padStart(2, '0'), value: feeValueRaw });
    }
  }

  // Sisipkan tag 54 (dan fee jika ada) sebelum tag 62 (Additional Data) atau di akhir sebelum CRC
  const insertIndex = tags.findIndex(function (item) {
    return parseInt(item.tag, 10) >= 62;
  });

  const toInsert = [amountTag].concat(extraTags);
  if (insertIndex === -1) {
    tags = tags.concat(toInsert);
  } else {
    tags.splice.apply(tags, [insertIndex, 0].concat(toInsert));
  }

  const bodyWithoutCrc = tags
    .map(function (item) {
      return buildTLV(item.tag, item.value);
    })
    .join('');

  const payloadForCrc = bodyWithoutCrc + '6304';
  const crc16 = calculateCRC16CCITT(payloadForCrc);
  const dynamicQrString = payloadForCrc + crc16;

  return {
    original_qr_string: rawQr,
    dynamic_qr_string: dynamicQrString,
    amount: amountStr,
    crc16: crc16,
    parsed_tags: tags
  };
}

module.exports = {
  calculateCRC16CCITT,
  parseTLV,
  convertStaticQrisToDynamic
};
