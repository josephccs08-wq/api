/**
 * Parser & Konverter QRIS EMVCo TLV ke QRIS Dinamis Bernominal
 * Mendukung perubahan tag 01 (Point of Initiation Method) menjadi "12",
 * penyisipan tag 54 (Transaction Amount), opsional fee tag 55/56/57,
 * serta perhitungan ulang checksum CRC16-CCITT pada tag 6304.
 */

function computeCrc16Ccitt(payloadWithoutCrc) {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutCrc.length; i++) {
    crc ^= payloadWithoutCrc.charCodeAt(i) << 8;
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
  const strTag = String(tag).padStart(2, '0');
  const strVal = String(value);
  const len = String(strVal.length).padStart(2, '0');
  return `${strTag}${len}${strVal}`;
}

/**
 * Mengurai string EMVCo TLV menjadi array objek { tag, length, value }
 */
function parseEmvCoTlv(qrString) {
  if (!qrString || typeof qrString !== 'string') {
    throw new Error('QR string tidak boleh kosong.');
  }

  const raw = qrString.trim();
  const tags = [];
  let cursor = 0;

  while (cursor < raw.length) {
    if (cursor + 4 > raw.length) {
      throw new Error(`Format TLV tidak lengkap pada posisi ${cursor}.`);
    }

    const tag = raw.slice(cursor, cursor + 2);
    const lenStr = raw.slice(cursor + 2, cursor + 4);

    if (!/^\d{2}$/.test(lenStr)) {
      throw new Error(`Panjang TLV tidak valid ("${lenStr}") pada tag ${tag}.`);
    }

    const length = parseInt(lenStr, 10);
    const valStart = cursor + 4;
    const valEnd = valStart + length;

    if (valEnd > raw.length) {
      throw new Error(`Nilai TLV tag ${tag} melebihi panjang string QR.`);
    }

    const value = raw.slice(valStart, valEnd);
    tags.push({
      tag,
      length,
      value
    });

    cursor = valEnd;
  }

  return tags;
}

/**
 * Mengambil sub-tag merchant info (tag 26-51) seperti merchant ID / NMID.
 */
function extractMerchantDetails(tags) {
  let merchantName = null;
  let merchantCity = null;
  let postalCode = null;
  let nmid = null;
  let pointOfInitiation = null;

  for (const item of tags) {
    if (item.tag === '01') {
      pointOfInitiation = item.value;
    } else if (item.tag === '59') {
      merchantName = item.value;
    } else if (item.tag === '60') {
      merchantCity = item.value;
    } else if (item.tag === '61') {
      postalCode = item.value;
    } else if (/^(2[6-9]|3[0-9]|4[0-9]|5[0-1])$/.test(item.tag)) {
      try {
        const subTags = parseEmvCoTlv(item.value);
        for (const sub of subTags) {
          if (sub.tag === '02' || sub.tag === '01' || sub.tag === '03') {
            if (!nmid && sub.value.length >= 6) {
              nmid = sub.value;
            }
          }
        }
      } catch {
        // Bukan nested TLV
      }
    }
  }

  return {
    merchant_name: merchantName,
    merchant_city: merchantCity,
    postal_code: postalCode,
    nmid,
    point_of_initiation: pointOfInitiation
  };
}

/**
 * Validasi dan format nominal transaksi (tag 54).
 */
function normalizeAmount(rawAmount) {
  if (rawAmount === undefined || rawAmount === null || String(rawAmount).trim() === '') {
    throw new Error('Nominal (amount / nominal) wajib diisi.');
  }

  const numeric = Number(String(rawAmount).replace(/[^\d.]/g, ''));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error('Nominal harus berupa angka positif lebih dari 0.');
  }

  return Number.isInteger(numeric) ? String(numeric) : String(Number(numeric.toFixed(2)));
}

/**
 * Mengonversi QRIS statis menjadi QRIS dinamis bernominal.
 * Mendukung opsional fee_type ('flat' / 'rupiah' / 'nominal' atau 'percent' / 'persen') dan fee_value.
 */
function convertStaticToDynamicQris({
  qr_string,
  amount,
  fee_type = null,
  fee_value = null
}) {
  const parsedTags = parseEmvCoTlv(qr_string);
  const formattedAmount = normalizeAmount(amount);

  const filteredTags = parsedTags.filter((t) => t.tag !== '54' && t.tag !== '63');

  let hasTag01 = false;
  const updatedTags = filteredTags.map((t) => {
    if (t.tag === '01') {
      hasTag01 = true;
      return { tag: '01', length: 2, value: '12' };
    }
    return t;
  });

  if (!hasTag01) {
    updatedTags.unshift({ tag: '01', length: 2, value: '12' });
  }

  const tag54 = {
    tag: '54',
    length: formattedAmount.length,
    value: formattedAmount
  };

  const insertIdx = updatedTags.findIndex((t) => t.tag === '58');
  if (insertIdx >= 0) {
    updatedTags.splice(insertIdx, 0, tag54);
  } else {
    updatedTags.push(tag54);
  }

  if (fee_value !== undefined && fee_value !== null && String(fee_value).trim() !== '') {
    const cleanFeeVal = String(Number(String(fee_value).replace(/[^\d.]/g, '')));
    if (Number.isFinite(Number(cleanFeeVal)) && Number(cleanFeeVal) > 0) {
      const normalizedType = String(fee_type || 'flat').toLowerCase();
      const isPercent =
        normalizedType === 'percent' ||
        normalizedType === 'percentage' ||
        normalizedType === 'persen' ||
        normalizedType === '03';

      for (let i = updatedTags.length - 1; i >= 0; i--) {
        if (['55', '56', '57'].includes(updatedTags[i].tag)) {
          updatedTags.splice(i, 1);
        }
      }

      const countryIdx = updatedTags.findIndex((t) => t.tag === '58');
      const targetPos = countryIdx >= 0 ? countryIdx : updatedTags.length;

      if (isPercent) {
        updatedTags.splice(
          targetPos,
          0,
          { tag: '55', length: 2, value: '03' },
          { tag: '57', length: cleanFeeVal.length, value: cleanFeeVal }
        );
      } else {
        updatedTags.splice(
          targetPos,
          0,
          { tag: '55', length: 2, value: '02' },
          { tag: '56', length: cleanFeeVal.length, value: cleanFeeVal }
        );
      }
    }
  }

  const bodyWithoutCrc = updatedTags
    .map((t) => formatTlv(t.tag, String(t.value).length > 0 ? t.value : ''))
    .join('');

  const payloadForCrc = `${bodyWithoutCrc}6304`;
  const crc16 = computeCrc16Ccitt(payloadForCrc);
  const dynamicQrString = `${payloadForCrc}${crc16}`;

  const finalTags = parseEmvCoTlv(dynamicQrString).map((item) => ({
    tag: item.tag,
    length: String(item.length).padStart(2, '0'),
    value: item.value
  }));

  const details = extractMerchantDetails(parseEmvCoTlv(dynamicQrString));

  return {
    dynamic_qr_string: dynamicQrString,
    amount: formattedAmount,
    crc16,
    merchant_name: details.merchant_name,
    merchant_city: details.merchant_city,
    nmid: details.nmid,
    point_of_initiation: details.point_of_initiation,
    parsed_tags: finalTags
  };
}

module.exports = {
  computeCrc16Ccitt,
  parseEmvCoTlv,
  extractMerchantDetails,
  convertStaticToDynamicQris
};
