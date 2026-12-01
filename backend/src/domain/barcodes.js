'use strict';

// Preserves Posnic GTIN check-digit & canonicalization logic (api/src/utils/gtin.js,
// © Posnic Innovations Private Limited, AGPL-3.0-only; adapted 2026-12-01)
// and adds Code 128 barcode generation & rendering via bwip-js.

const bwipjs = require('bwip-js');

const VALID_GTIN_LENGTHS = new Set([8, 12, 13, 14]);

function normalizeBarcode(raw) {
  return String(raw == null ? '' : raw).trim();
}

function gtinCheckDigit(digitsWithoutCheck) {
  const s = String(digitsWithoutCheck);
  let sum = 0;
  for (let i = 0; i < s.length; i += 1) {
    const fromRight = s.length - 1 - i;
    const weight = fromRight % 2 === 0 ? 3 : 1;
    sum += Number(s[i]) * weight;
  }
  return (10 - (sum % 10)) % 10;
}

function isValidGtin(raw) {
  const digits = String(raw || '').replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits) || !VALID_GTIN_LENGTHS.has(digits.length)) return false;
  return gtinCheckDigit(digits.slice(0, -1)) === Number(digits[digits.length - 1]);
}

function toGtin14(raw) {
  const digits = String(raw || '').replace(/[\s-]/g, '');
  return isValidGtin(digits) ? digits.padStart(14, '0') : null;
}

function buildStoreBarcode(prefix = '200', sequenceNumber = 1) {
  const cleanPrefix = String(prefix || '200').replace(/[^A-Z0-9]/gi, '').toUpperCase() || '200';
  if (/^\d{1,3}$/.test(cleanPrefix)) {
    const body = `${cleanPrefix.padEnd(3, '0')}${String(sequenceNumber).padStart(9, '0').slice(-9)}`;
    return `${body}${gtinCheckDigit(body)}`;
  }
  return `${cleanPrefix}-${String(sequenceNumber).padStart(6, '0')}`;
}

async function renderCode128Png(barcodeText, { height = 10, scale = 2, includeText = true } = {}) {
  const text = normalizeBarcode(barcodeText);
  if (!text) throw new Error('Barcode text is required.');
  return bwipjs.toBuffer({
    bcid: 'code128',
    text,
    scale,
    height,
    includetext: includeText,
    textxalign: 'center',
    textsize: 9,
  });
}

function renderCode128Svg(barcodeText, { height = 10, includeText = true } = {}) {
  const text = normalizeBarcode(barcodeText);
  if (!text) throw new Error('Barcode text is required.');
  return bwipjs.toSVG({
    bcid: 'code128',
    text,
    height,
    includetext: includeText,
    textxalign: 'center',
    textsize: 9,
  });
}

module.exports = {
  normalizeBarcode,
  gtinCheckDigit,
  isValidGtin,
  toGtin14,
  buildStoreBarcode,
  renderCode128Png,
  renderCode128Svg,
};
