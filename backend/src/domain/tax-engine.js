'use strict';

// Preserves and extends verified Posnic POS tax, rounding & statutory GST netting logic
// (Original source: api/src/services/tax-engine.js, sale-header.js, utils/tax-netting.js,
//  © Posnic Innovations Private Limited, AGPL-3.0-only; adapted for PostgreSQL 2026-12-01).

const { ValidationError } = require('../utils/errors');

function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round3(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function toPaise(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new ValidationError('Invalid monetary amount.');
  return Math.round((n + Number.EPSILON) * 100);
}

function fromPaise(paise) {
  return Math.round(paise) / 100;
}

/**
 * Posnic canonical 6-branch line tax engine (inclusive/exclusive x fixed/%/no discount).
 */
function computeLineTax(line) {
  const sellingPrice = Number(line.sellingPrice) || 0;
  const itemQuantity = Number(line.itemQuantity) || 0;
  const itemAmount = Number(line.itemAmount ?? sellingPrice * itemQuantity) || 0;
  const itemTax = Number(line.itemTax) || 0;
  const taxType = line.taxType === 'exclusive' ? 'exclusive' : 'inclusive';
  const discountAmount = Number(line.discountAmount) || 0; // per-unit fixed discount
  const discountPercentage = Number(line.discountPercentage) || 0;

  if (itemQuantity <= 0) throw new ValidationError('Quantity must be greater than zero.');
  if (sellingPrice < 0) throw new ValidationError('Unit price cannot be negative.');
  if (discountAmount < 0 || discountPercentage < 0 || discountPercentage > 100) {
    throw new ValidationError('Line discount must be non-negative and at most 100%.');
  }

  let total = 0;
  let tax = 0;
  let discount = 0;
  let subtotal = 0; // pre-discount base amount

  if (discountAmount > 0 && itemTax > 0) {
    const lineDisc = discountAmount * itemQuantity;
    if (lineDisc > itemAmount) throw new ValidationError('Line discount exceeds line amount.');
    if (taxType === 'exclusive') {
      const taxable = itemAmount - lineDisc;
      tax = (taxable * itemTax) / 100;
      total = taxable + tax;
      discount = lineDisc;
      subtotal = itemAmount;
    } else {
      const grossAfterDisc = itemAmount - lineDisc;
      const taxable = grossAfterDisc / (1 + itemTax / 100);
      tax = grossAfterDisc - taxable;
      total = grossAfterDisc;
      discount = lineDisc;
      subtotal = itemAmount / (1 + itemTax / 100);
    }
  } else if (discountPercentage > 0 && itemTax > 0) {
    const factor = 1 - discountPercentage / 100;
    if (taxType === 'exclusive') {
      discount = itemAmount * (discountPercentage / 100);
      const taxable = itemAmount - discount;
      tax = (taxable * itemTax) / 100;
      total = taxable + tax;
      subtotal = itemAmount;
    } else {
      total = itemAmount * factor;
      const baseBeforeDisc = itemAmount / (1 + itemTax / 100);
      discount = baseBeforeDisc * (discountPercentage / 100);
      const taxable = baseBeforeDisc - discount;
      tax = total - taxable;
      subtotal = baseBeforeDisc;
    }
  } else if (itemTax > 0) {
    if (taxType === 'exclusive') {
      subtotal = itemAmount;
      tax = (itemAmount * itemTax) / 100;
      total = itemAmount + tax;
    } else {
      total = itemAmount;
      subtotal = itemAmount / (1 + itemTax / 100);
      tax = total - subtotal;
    }
  } else if (discountAmount > 0) {
    const lineDisc = discountAmount * itemQuantity;
    if (lineDisc > itemAmount) throw new ValidationError('Line discount exceeds line amount.');
    subtotal = itemAmount;
    discount = lineDisc;
    total = itemAmount - lineDisc;
  } else if (discountPercentage > 0) {
    subtotal = itemAmount;
    discount = itemAmount * (discountPercentage / 100);
    total = itemAmount - discount;
  } else {
    subtotal = itemAmount;
    total = itemAmount;
  }

  const taxableAmount = round2(total - tax);
  const taxRounded = round2(tax);
  const totalRounded = round2(taxableAmount + taxRounded);

  return {
    subtotal: round2(subtotal),
    discount: round2(discount),
    taxableAmount,
    tax: taxRounded,
    taxForItem: taxRounded,
    total: totalRounded,
    effectiveTax: itemTax,
    effectiveTaxType: taxType,
  };
}

function roundSaleTotal(value, roundOffEnabled = true) {
  const amount = round2(value);
  const total = roundOffEnabled ? Math.round(amount) : amount;
  return {
    total: round2(total),
    roundOff: round2(total - amount),
  };
}

/**
 * Statutory Indian GST head-by-head ITC netting (IGST -> CGST -> SGST; CGST & SGST never cross-offset).
 */
function netTaxHeads(output = {}, input = {}) {
  const liab = {
    igst: round2(output.igst || 0),
    cgst: round2(output.cgst || 0),
    sgst: round2(output.sgst || 0),
  };
  const cred = {
    igst: round2(input.igst || 0),
    cgst: round2(input.cgst || 0),
    sgst: round2(input.sgst || 0),
  };
  const spend = (from, to) => {
    const used = Math.min(cred[from], liab[to]);
    cred[from] = round2(cred[from] - used);
    liab[to] = round2(liab[to] - used);
  };
  spend('igst', 'igst');
  spend('igst', 'cgst');
  spend('igst', 'sgst');
  spend('cgst', 'cgst');
  spend('cgst', 'igst');
  spend('sgst', 'sgst');
  spend('sgst', 'igst');

  const net = {
    igst: liab.igst,
    cgst: liab.cgst,
    sgst: liab.sgst,
    total: round2(liab.igst + liab.cgst + liab.sgst),
  };
  const creditCarried = round2(cred.igst + cred.cgst + cred.sgst);
  return { net, creditCarried, remainingCredit: cred };
}

module.exports = {
  round2,
  round3,
  toPaise,
  fromPaise,
  computeLineTax,
  roundSaleTotal,
  netTaxHeads,
};
