'use strict';

// Authoritative server-side POS pricing, discount, GST, minimum-margin & below-cost engine.
// Adapts Posnic pricing-authority + tax-engine + sale-header to PostgreSQL variants.

const { computeLineTax, round2, round3, roundSaleTotal } = require('../domain/tax-engine');
const { isInterStateSupply, splitGstAmount } = require('../domain/gst');
const { hasPermission, ROLE_KEYS } = require('../config/permissions');
const { assertValidApproval } = require('../domain/approval-token');
const { ValidationError, ForbiddenError, ConflictError } = require('../utils/errors');

function evaluateDraftCartLines(rawItems, variantMap, shop, enforceStock) {
  const globalAllowNeg = Boolean(shop.allow_negative_stock_global);
  let anyPriceOverride = false;
  let preHeaderGrossTotal = 0;

  const draftLines = rawItems.map((reqLine, idx) => {
    const v = variantMap.get(reqLine.variant_id);
    if (!v) throw new ValidationError(`Cart line ${idx + 1}: product variant not found.`);
    if (v.status !== 'active' || v.product_status !== 'active') {
      throw new ConflictError(`"${v.product_name}" is inactive or archived and cannot be sold.`, 'ITEM_INACTIVE');
    }

    const qty = round3(reqLine.quantity);
    if (qty <= 0) throw new ValidationError(`Quantity for "${v.product_name}" must be greater than zero.`);

    const allowNeg = Boolean(v.allow_negative_stock || globalAllowNeg);
    if (enforceStock && v.track_inventory && !allowNeg && Number(v.stock_qty) < qty) {
      throw new ConflictError(
        `Insufficient stock for "${v.product_name} (${v.variant_name})": available ${Number(v.stock_qty)}, requested ${qty}.`,
        'INSUFFICIENT_STOCK',
        { variantId: v.id, available: Number(v.stock_qty), requested: qty }
      );
    }

    const cataloguePrice = round2(v.selling_price);
    const submittedUnitPrice =
      reqLine.unit_price !== undefined && reqLine.unit_price !== null && reqLine.unit_price !== ''
        ? round2(reqLine.unit_price)
        : cataloguePrice;

    const priceOverridden = submittedUnitPrice !== cataloguePrice;
    if (priceOverridden) anyPriceOverride = true;

    const discountType = reqLine.discount_type === 'percent' ? 'percent' : 'fixed';
    const discountInput = round2(reqLine.discount_input ?? reqLine.discount ?? 0);
    const gstRate = shop.gst_enabled && v.supply_nature === 'taxable' ? Number(v.gst_rate || 0) : 0;
    const taxType = v.tax_inclusive ? 'inclusive' : 'exclusive';

    const lineCalc = computeLineTax({
      sellingPrice: submittedUnitPrice,
      itemQuantity: qty,
      itemAmount: round2(submittedUnitPrice * qty),
      itemTax: gstRate,
      taxType,
      discountAmount: discountType === 'fixed' ? discountInput : 0,
      discountPercentage: discountType === 'percent' ? discountInput : 0,
    });

    const unitCostAtSale = round2(v.weighted_avg_cost > 0 ? v.weighted_avg_cost : v.purchase_price);
    const lineCostTotal = round2(unitCostAtSale * qty);
    preHeaderGrossTotal = round2(preHeaderGrossTotal + lineCalc.total);

    return {
      v, qty, cataloguePrice, unitPrice: submittedUnitPrice, priceOverridden,
      discountType, discountInput, gstRate, taxInclusive: Boolean(v.tax_inclusive),
      unitCostAtSale, lineCostTotal, preHeader: lineCalc,
    };
  });

  return { draftLines, anyPriceOverride, preHeaderGrossTotal };
}

function enforceCartPolicies({
  shop,
  actor,
  anyPriceOverride,
  effectiveDiscountPct,
  belowCostDetected,
  minMarginViolated,
  token,
  enforce,
}) {
  const userMaxDiscount =
    actor.role_key === ROLE_KEYS.OWNER || hasPermission(actor, 'pos', 'unrestricted_discount')
      ? 100
      : actor.max_discount_override != null
        ? Number(actor.max_discount_override)
        : actor.role_key === ROLE_KEYS.MANAGER
          ? Number(shop.manager_max_discount_percent ?? 25)
          : Number(shop.max_staff_discount_percent ?? 5);

  const warnings = [];
  let approvedByUserId = null;
  let requiredApprovalAction = null;
  let approvalReason = '';

  if (anyPriceOverride && !hasPermission(actor, 'pos', 'price_override')) {
    const ap = assertValidApproval(token, ['price_override'], actor.id);
    if (!ap) {
      requiredApprovalAction = 'price_override';
      approvalReason = 'Unit price override requires Manager PIN approval.';
      if (enforce) {
        throw new ForbiddenError(approvalReason, 'MANAGER_APPROVAL_REQUIRED', { requiredAction: 'price_override' });
      }
    } else {
      approvedByUserId = ap.approved_by;
    }
  }

  if (effectiveDiscountPct > userMaxDiscount + 1e-6) {
    const ap = assertValidApproval(token, ['discount_override'], actor.id);
    if (!ap) {
      requiredApprovalAction = requiredApprovalAction || 'discount_override';
      approvalReason = `Total discount (${effectiveDiscountPct}%) exceeds your allowed limit (${userMaxDiscount}%). Manager PIN required.`;
      if (enforce) {
        throw new ForbiddenError(approvalReason, 'MANAGER_APPROVAL_REQUIRED', {
          requiredAction: 'discount_override',
          effectiveDiscountPct,
          allowedMaxPct: userMaxDiscount,
        });
      }
    } else {
      approvedByUserId = ap.approved_by;
    }
  }

  if (belowCostDetected || minMarginViolated) {
    const label = belowCostDetected
      ? 'Selling below purchase cost'
      : `Margin below minimum ${shop.min_margin_percent}%`;
    warnings.push(label);
    if (shop.below_cost_policy === 'block' && actor.role_key !== ROLE_KEYS.OWNER) {
      if (enforce) throw new ForbiddenError(`${label} is blocked by shop policy.`, 'BELOW_COST_BLOCKED');
    } else if (shop.below_cost_policy === 'manager_pin' && !hasPermission(actor, 'pos', 'below_cost_override')) {
      const ap = assertValidApproval(token, ['below_cost_override', 'discount_override'], actor.id);
      if (!ap) {
        requiredApprovalAction = requiredApprovalAction || 'below_cost_override';
        approvalReason = `${label} requires Manager PIN approval.`;
        if (enforce) {
          throw new ForbiddenError(approvalReason, 'MANAGER_APPROVAL_REQUIRED', { requiredAction: 'below_cost_override' });
        }
      } else {
        approvedByUserId = ap.approved_by;
      }
    }
  }

  return {
    warnings,
    approvedByUserId,
    requiresApproval: Boolean(requiredApprovalAction),
    requiredApprovalAction,
    approvalReason,
    allowedMaxDiscountPct: userMaxDiscount,
  };
}


function evaluatePosCart({
  rawItems = [],
  variantMap,
  shop,
  customer = null,
  payload = {},
  actor,
  enforceStockAndApprovals = true,
}) {
  if (!Array.isArray(rawItems) || !rawItems.length) {
    throw new ValidationError('Add at least one item to the POS cart.');
  }

  const placeOfSupply = String(
    payload.place_of_supply || payload.customer_state || customer?.state || shop.state || ''
  ).trim();
  const buyerGstin = String(payload.customer_gstin || customer?.gstin || '').trim().toUpperCase();
  const interState = Boolean(
    shop.gst_enabled && isInterStateSupply(shop.state_code || shop.state, placeOfSupply, buyerGstin)
  );

  const { draftLines, anyPriceOverride, preHeaderGrossTotal } = evaluateDraftCartLines(
    rawItems,
    variantMap,
    shop,
    enforceStockAndApprovals
  );

  const invDiscType = payload.invoice_discount_type === 'percent' ? 'percent' : 'fixed';
  const invDiscInput = round2(payload.invoice_discount_input ?? payload.invoice_discount ?? 0);
  if (invDiscInput < 0) throw new ValidationError('Invoice discount cannot be negative.');
  if (invDiscType === 'percent' && invDiscInput > 100) throw new ValidationError('Invoice % discount cannot exceed 100%.');
  if (invDiscType === 'fixed' && invDiscInput > preHeaderGrossTotal) throw new ValidationError('Invoice discount exceeds cart amount.');

  const invoiceDiscountAmount =
    invDiscType === 'percent'
      ? round2(preHeaderGrossTotal * (invDiscInput / 100))
      : round2(invDiscInput);

  let remainingInvDisc = invoiceDiscountAmount;
  let subtotal = 0, lineDiscountTotal = 0, taxableTotal = 0, cgstTotal = 0, sgstTotal = 0, igstTotal = 0, taxTotal = 0, historicalCostTotal = 0;
  let belowCostDetected = false, minMarginViolated = false;

  const finalLines = draftLines.map((dl, idx) => {
    const share = preHeaderGrossTotal > 0
      ? idx === draftLines.length - 1
        ? remainingInvDisc
        : round2((dl.preHeader.total / preHeaderGrossTotal) * invoiceDiscountAmount)
      : 0;
    remainingInvDisc = round2(remainingInvDisc - share);
    const netGross = round2(Math.max(0, dl.preHeader.total - share));
    const taxable = dl.gstRate > 0 ? round2(netGross / (1 + dl.gstRate / 100)) : netGross;
    const split = splitGstAmount(round2(netGross - taxable), interState);

    if (dl.unitCostAtSale > 0 && taxable < dl.lineCostTotal) belowCostDetected = true;
    if (Number(shop.min_margin_percent) > 0 && dl.lineCostTotal > 0) {
      if (((taxable - dl.lineCostTotal) / dl.lineCostTotal) * 100 + 1e-6 < Number(shop.min_margin_percent)) {
        minMarginViolated = true;
      }
    }

    subtotal = round2(subtotal + dl.preHeader.subtotal);
    lineDiscountTotal = round2(lineDiscountTotal + dl.preHeader.discount);
    taxableTotal = round2(taxableTotal + taxable);
    cgstTotal = round2(cgstTotal + split.cgst);
    sgstTotal = round2(sgstTotal + split.sgst);
    igstTotal = round2(igstTotal + split.igst);
    taxTotal = round2(taxTotal + split.total);
    historicalCostTotal = round2(historicalCostTotal + dl.lineCostTotal);

    return {
      ...dl,
      lineDiscountAmount: dl.preHeader.discount,
      allocatedInvoiceDiscount: share,
      taxableAmount: taxable,
      cgstAmount: split.cgst,
      sgstAmount: split.sgst,
      igstAmount: split.igst,
      taxAmount: split.total,
      lineTotal: round2(taxable + split.total),
    };
  });

  const totalDiscount = round2(lineDiscountTotal + invoiceDiscountAmount);
  const grossBeforeDiscount = round2(preHeaderGrossTotal + lineDiscountTotal);
  const effectiveDiscountPct = grossBeforeDiscount > 0 ? round2((totalDiscount / grossBeforeDiscount) * 100) : 0;
  const { total: grandTotal, roundOff } = roundSaleTotal(round2(taxableTotal + taxTotal), shop.round_off_enabled);

  const policyResult = enforceCartPolicies({
    shop, actor, anyPriceOverride, effectiveDiscountPct, belowCostDetected,
    minMarginViolated, token: payload.approval_token || null, enforce: enforceStockAndApprovals,
  });

  return {
    placeOfSupply, buyerGstin, interState, subtotal, lineDiscountTotal,
    invoiceDiscountType: invDiscType, invoiceDiscountInput: invDiscInput, invoiceDiscountAmount,
    totalDiscount, effectiveDiscountPct, taxableTotal, cgstTotal, sgstTotal, igstTotal,
    taxTotal, roundOff, grandTotal, historicalCostTotal, belowCostDetected,
    warnings: policyResult.warnings,
    requires_approval: policyResult.requiresApproval,
    required_approval_action: policyResult.requiredApprovalAction,
    approval_reason: policyResult.approvalReason,
    allowed_max_discount_pct: policyResult.allowedMaxDiscountPct,
    anyPriceOverride,
    approvedByUserId: policyResult.approvedByUserId,
    lines: finalLines,
  };
}

module.exports = { evaluatePosCart };

