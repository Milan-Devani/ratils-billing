'use strict';

// Preserves and extends Posnic Indian GST place-of-supply & GSTIN validation rules
// (Original source: api/src/helpers/gst-place.js & api/src/json/gst_state_code.json,
//  © Posnic Innovations Private Limited, AGPL-3.0-only; adapted 2026-12-01).

const { round2 } = require('./tax-engine');
const { ValidationError } = require('../utils/errors');

const INDIAN_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '25', name: 'Daman and Diu' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh (Old)' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function resolveStateCode(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{1,2}$/.test(raw)) {
    const padded = raw.padStart(2, '0');
    return INDIAN_STATES.some((s) => s.code === padded) ? padded : '';
  }
  const normalized = raw.toLowerCase().replace(/\s+/g, ' ');
  if (normalized === 'pondicherry') return '34';
  const match = INDIAN_STATES.find((s) => s.name.toLowerCase() === normalized);
  return match ? match.code : '';
}

function stateNameFromCode(code) {
  const padded = String(code || '').padStart(2, '0');
  return INDIAN_STATES.find((s) => s.code === padded)?.name || '';
}

function validateGstin(gstin, optionalState = '') {
  const clean = String(gstin || '').trim().toUpperCase();
  if (!clean) return { clean: '', stateCode: '', stateName: '' };
  if (!GSTIN_REGEX.test(clean)) {
    throw new ValidationError(`Invalid GSTIN format: "${clean}". Expected 15-character Indian GSTIN.`);
  }
  const prefixCode = clean.slice(0, 2);
  const stateName = stateNameFromCode(prefixCode);
  if (!stateName) {
    throw new ValidationError(`GSTIN "${clean}" has an unrecognized state code "${prefixCode}".`);
  }
  if (optionalState) {
    const givenCode = resolveStateCode(optionalState);
    if (givenCode && givenCode !== prefixCode) {
      throw new ValidationError(`GSTIN "${clean}" state (${stateName}) does not match selected state (${optionalState}).`);
    }
  }
  return { clean, stateCode: prefixCode, stateName };
}

function isInterStateSupply(shopStateOrCode, placeOfSupplyOrCode, customerGstin = '') {
  const shopCode = resolveStateCode(shopStateOrCode);
  let buyerCode = '';
  if (customerGstin && /^\d{2}/.test(customerGstin.trim())) {
    buyerCode = customerGstin.trim().slice(0, 2);
  } else {
    buyerCode = resolveStateCode(placeOfSupplyOrCode);
  }
  if (!shopCode || !buyerCode) return false;
  return shopCode !== buyerCode;
}

function splitGstAmount(taxAmount, isInterState) {
  const totalTax = round2(taxAmount);
  if (totalTax <= 0) {
    return { cgst: 0, sgst: 0, igst: 0, total: 0 };
  }
  if (isInterState) {
    return { cgst: 0, sgst: 0, igst: totalTax, total: totalTax };
  }
  const cgst = round2(totalTax / 2);
  const sgst = round2(totalTax - cgst);
  return { cgst, sgst, igst: 0, total: totalTax };
}

module.exports = {
  INDIAN_STATES,
  GSTIN_REGEX,
  resolveStateCode,
  stateNameFromCode,
  validateGstin,
  isInterStateSupply,
  splitGstAmount,
};
