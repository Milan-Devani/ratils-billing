'use strict';

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { stripFinancialFields } = require('../config/permissions');
const { round2, round3 } = require('../domain/tax-engine');
const { validateGstin } = require('../domain/gst');
const { evaluatePosCart } = require('./sales-calculator.service');
const { getShopSettings } = require('./settings.service');
const { generateSaleInvoicePdf } = require('./invoice-document.service');
const { dispatchWhatsappMessage } = require('./whatsapp.service');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

async function loadVariantMap(runner, variantIds, lockRows = false) {
  const sorted = [...new Set(variantIds.filter(Boolean))].sort();
  if (!sorted.length) return new Map();
  const lockClause = lockRows ? 'FOR UPDATE OF v' : '';
  const res = await runner.query(
    `SELECT
       v.*,
       p.name AS product_name,
       p.category_id,
       p.hsn_code,
       COALESCE(v.gst_rate_override, p.gst_rate) AS gst_rate,
       p.gst_rate AS product_gst_rate,
       p.tax_inclusive,
       p.supply_nature,
       p.unit_code,
       p.track_inventory,
       p.allow_negative_stock,
       p.status AS product_status
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     WHERE v.id = ANY($1::uuid[])
     ORDER BY v.id
     ${lockClause}`,
    [sorted]
  );
  return new Map(res.rows.map((r) => [r.id, r]));
}

async function previewPosSale(payload = {}, actor) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const [shopRes, variantMap, custRes] = await Promise.all([
    db.query('SELECT * FROM shop_settings WHERE id = 1'),
    loadVariantMap(db, items.map((i) => i.variant_id), false),
    payload.customer_id ? db.query('SELECT * FROM customers WHERE id = $1', [payload.customer_id]) : Promise.resolve({ rows: [] }),
  ]);

  const calc = evaluatePosCart({
    rawItems: items,
    variantMap,
    shop: shopRes.rows[0],
    customer: custRes.rows[0] || null,
    payload,
    actor,
    enforceStockAndApprovals: false,
  });

  return stripFinancialFields(
    {
      ...calc,
      lines: calc.lines.map((l) => ({
        variant_id: l.v.id,
        product_name: l.v.product_name,
        variant_name: l.v.variant_name,
        quantity: l.qty,
        catalogue_price: l.cataloguePrice,
        unit_price: l.unitPrice,
        line_discount_amount: l.lineDiscountAmount,
        allocated_invoice_discount: l.allocatedInvoiceDiscount,
        tax_inclusive: l.taxInclusive,
        taxable_amount: l.taxableAmount,
        gst_rate: l.gstRate,
        cgst_amount: l.cgstAmount,
        sgst_amount: l.sgstAmount,
        igst_amount: l.igstAmount,
        tax_amount: l.taxAmount,
        line_total: l.lineTotal,
      })),
    },
    actor
  );
}

async function getSaleById(saleId, user) {
  const saleRes = await db.query('SELECT * FROM sales WHERE id = $1', [saleId]);
  const sale = saleRes.rows[0];
  if (!sale) throw new NotFoundError('Invoice not found.');

  const [itemsRes, payRes, cnRes] = await Promise.all([
    db.query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY product_name ASC', [saleId]),
    db.query('SELECT * FROM sale_payments WHERE sale_id = $1 ORDER BY paid_at ASC', [saleId]),
    db.query('SELECT * FROM credit_notes WHERE sale_id = $1 ORDER BY credit_note_date DESC', [saleId]),
  ]);

  return stripFinancialFields(
    {
      ...sale,
      items: itemsRes.rows,
      payments: payRes.rows,
      credit_notes: cnRes.rows,
    },
    user
  );
}

function assertNoSensitiveCardCredentials(obj = {}) {
  if (!obj || typeof obj !== 'object') return;
  const bannedKeys = ['card_number', 'cardNumber', 'pan', 'cvv', 'cvc', 'pin_block', 'track_data'];
  for (const k of bannedKeys) {
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      throw new ValidationError('Do not transmit or store card numbers, CVV, or sensitive card credentials.', 'CARD_CREDENTIALS_FORBIDDEN');
    }
  }
  if (String(obj.payment_method || '').toLowerCase() === 'card' && obj.reference) {
    const digitsOnly = String(obj.reference).replace(/[\s-]/g, '');
    if (/^\d{13,19}$/.test(digitsOnly)) {
      throw new ValidationError('Use terminal RRN / auth code or last 4 digits only — never enter a full card number.', 'CARD_CREDENTIALS_FORBIDDEN');
    }
  }
}

function resolveSalePayments(payload, grandTotal, hasCustomer) {
  assertNoSensitiveCardCredentials(payload);
  let rawPayments = Array.isArray(payload.payments) && payload.payments.length
    ? payload.payments
    : payload.paid_amount !== undefined
      ? Number(payload.paid_amount) > 0
        ? [{ payment_method: payload.payment_method || 'cash', amount: Number(payload.paid_amount), reference: payload.payment_reference || '' }]
        : []
      : [{ payment_method: payload.payment_method || 'cash', amount: grandTotal, reference: payload.payment_reference || '' }];

  let totalPaidRaw = 0;
  const normalizedPayments = [];
  for (const p of rawPayments) {
    assertNoSensitiveCardCredentials(p);
    const amt = round2(p.amount);
    if (!Number.isFinite(amt) || amt < 0) {
      throw new ValidationError('Payment amount must be a valid non-negative number.');
    }
    if (amt === 0) continue;
    if (String(p.payment_method).toLowerCase() === 'credit') continue;
    totalPaidRaw = round2(totalPaidRaw + amt);
    normalizedPayments.push({
      payment_method: String(p.payment_method || 'cash').toLowerCase(),
      amount: amt,
      reference: String(p.reference || '').trim(),
      notes: String(p.notes || '').trim(),
    });
  }

  const cashTendered = round2(payload.cash_tendered ?? (normalizedPayments[0]?.payment_method === 'cash' ? totalPaidRaw : 0));
  let changeReturned = 0;
  let paidAmount = totalPaidRaw;

  if (paidAmount > grandTotal) {
    const excess = round2(paidAmount - grandTotal);
    const cashRow = normalizedPayments.find((p) => p.payment_method === 'cash');
    if (!cashRow || cashRow.amount < excess) {
      throw new ValidationError('Non-cash payments cannot exceed the invoice grand total.');
    }
    cashRow.amount = round2(cashRow.amount - excess);
    changeReturned = excess;
    paidAmount = grandTotal;
  } else if (cashTendered > paidAmount && normalizedPayments.some((p) => p.payment_method === 'cash')) {
    changeReturned = round2(cashTendered - paidAmount);
  }

  const balanceDue = round2(Math.max(0, grandTotal - paidAmount));
  if (balanceDue > 0 && !hasCustomer) {
    throw new ValidationError('Select or add a customer to record a partial payment or credit sale.');
  }

  const paymentStatus = balanceDue <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
  const primaryMethod =
    normalizedPayments.length > 1
      ? 'split'
      : normalizedPayments[0]?.payment_method || (balanceDue > 0 ? 'credit' : 'cash');

  return { normalizedPayments: normalizedPayments.filter((p) => p.amount > 0), paidAmount, balanceDue, cashTendered, changeReturned, paymentStatus, primaryMethod };
}


async function createPosSale(payload = {}, actor) {
  const reqItems = Array.isArray(payload.items) ? payload.items : [];
  if (!reqItems.length) throw new ValidationError('Add at least one item to complete the sale.');

  // Check idempotency replay before opening write locks
  if (payload.idempotency_key) {
    const existing = await db.query('SELECT id FROM sales WHERE idempotency_key = $1', [payload.idempotency_key]);
    if (existing.rows[0]) {
      const saved = await getSaleById(existing.rows[0].id, actor);
      return { ...saved, idempotentReplay: true };
    }
  }

  const saleId = await db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const existing = await client.query('SELECT id FROM sales WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (existing.rows[0]) return existing.rows[0].id;
    }

    const shopRes = await client.query('SELECT * FROM shop_settings WHERE id = 1');
    const shop = shopRes.rows[0];

    let customer = null;
    if (payload.customer_id) {
      const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [payload.customer_id]);
      customer = custRes.rows[0];
      if (!customer) throw new NotFoundError('Selected customer not found.');
      if (customer.status !== 'active') {
        throw new ConflictError(`Customer "${customer.name}" is inactive and cannot be assigned to a new sale.`, 'CUSTOMER_INACTIVE');
      }
    }

    const variantMap = await loadVariantMap(client, reqItems.map((i) => i.variant_id), true);
    const calc = evaluatePosCart({
      rawItems: reqItems,
      variantMap,
      shop,
      customer,
      payload,
      actor,
      enforceStockAndApprovals: true,
    });

    if (calc.buyerGstin) {
      validateGstin(calc.buyerGstin, calc.placeOfSupply);
    }

    const paymentPlan = resolveSalePayments(payload, calc.grandTotal, Boolean(customer));
    const saleDate = payload.sale_date ? new Date(payload.sale_date) : new Date();
    const invoiceNumber = await nextDocumentNumber(client, 'sale', shop.invoice_prefix || 'INV', saleDate);

    const insSale = await client.query(
      `INSERT INTO sales
        (invoice_number, sale_date, customer_id, customer_name, customer_phone, customer_gstin,
         customer_company_name, customer_address, customer_state, place_of_supply, is_inter_state,
         subtotal, line_discount_total, invoice_discount_type, invoice_discount_input, invoice_discount_amount,
         total_discount, taxable_amount, cgst_amount, sgst_amount, igst_amount, tax_amount,
         round_off, grand_total, total_historical_cost, paid_amount, balance_due,
         cash_tendered, change_returned, payment_status, primary_payment_method,
         below_cost_warning, approved_by, notes, idempotency_key, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37)
       RETURNING *`,
      [
        invoiceNumber, saleDate, customer?.id || null,
        String(payload.customer_name || customer?.name || 'Walk-in Customer').trim(),
        String(payload.customer_phone || customer?.phone || '').trim(),
        calc.buyerGstin, String(payload.customer_company_name || customer?.company_name || '').trim(),
        String(payload.customer_address || customer?.address || '').trim(),
        String(payload.customer_state || customer?.state || '').trim(),
        calc.placeOfSupply, calc.interState,
        calc.subtotal, calc.lineDiscountTotal, calc.invoiceDiscountType, calc.invoiceDiscountInput,
        calc.invoiceDiscountAmount, calc.totalDiscount, calc.taxableTotal,
        calc.cgstTotal, calc.sgstTotal, calc.igstTotal, calc.taxTotal,
        calc.roundOff, calc.grandTotal, calc.historicalCostTotal,
        paymentPlan.paidAmount, paymentPlan.balanceDue, paymentPlan.cashTendered,
        paymentPlan.changeReturned, paymentPlan.paymentStatus, paymentPlan.primaryMethod,
        calc.belowCostDetected, calc.approvedByUserId, String(payload.notes || '').trim(),
        payload.idempotency_key || null, actor.id, actor.full_name,
      ]
    );
    const createdSale = insSale.rows[0];

    await commitSaleLinesPaymentsAndLedgers(client, { createdSale, calc, paymentPlan, customer, actor });
    return createdSale.id;
  });

  // Trigger non-blocking WhatsApp invoice delivery if requested (never cancels sale on failure)
  if (payload.send_whatsapp === true) {
    sendInvoiceOverWhatsapp(saleId, actor).catch(() => {});
  }

  return getSaleById(saleId, actor);
}


async function commitSaleLinesPaymentsAndLedgers(client, { createdSale, calc, paymentPlan, customer, actor }) {
  for (const line of calc.lines) {
    await client.query(
      `INSERT INTO sale_items
        (sale_id, product_id, variant_id, category_id, product_name, variant_name, sku, barcode,
         hsn_code, unit_code, attributes, quantity, catalogue_price, unit_price, mrp,
         unit_cost_at_sale, line_cost_total, tax_inclusive, supply_nature, discount_type,
         discount_input, line_discount_amount, allocated_invoice_discount, taxable_amount,
         gst_rate, cgst_amount, sgst_amount, igst_amount, tax_amount, line_total, price_overridden)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)`,
      [
        createdSale.id, line.v.product_id, line.v.id, line.v.category_id || null,
        line.v.product_name, line.v.variant_name, line.v.sku, line.v.barcode || '',
        line.v.hsn_code || '', line.v.unit_code || 'pcs', JSON.stringify(line.v.attributes || {}),
        line.qty, line.cataloguePrice, line.unitPrice, line.v.mrp || 0,
        line.unitCostAtSale, line.lineCostTotal, line.taxInclusive, line.v.supply_nature || 'taxable',
        line.discountType, line.discountInput, line.lineDiscountAmount, line.allocatedInvoiceDiscount,
        line.taxableAmount, line.gstRate, line.cgstAmount, line.sgstAmount, line.igstAmount,
        line.taxAmount, line.lineTotal, line.priceOverridden,
      ]
    );

    if (line.v.track_inventory) {
      const prevQty = round3(line.v.stock_qty);
      const nextQty = round3(prevQty - line.qty);
      await client.query('UPDATE product_variants SET stock_qty = $2, updated_at = NOW() WHERE id = $1', [line.v.id, nextQty]);
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,'sale',$2,$3,$4,$5,'sale',$6,$7,'POS Sale',$8,$9)`,
        [line.v.id, -line.qty, prevQty, nextQty, line.unitCostAtSale, createdSale.id, createdSale.invoice_number, actor.id, actor.full_name]
      );
      line.v.stock_qty = nextQty;
    }

    if (line.priceOverridden) {
      await writeAuditLog(client, {
        actorId: actor.id, actorName: actor.full_name, approvedBy: calc.approvedByUserId,
        action: 'POS_PRICE_ADJUSTMENT', entityType: 'sale', entityId: createdSale.id,
        summary: `Adjusted price on "${line.v.product_name}" from Rs.${line.cataloguePrice} to Rs.${line.unitPrice} on ${createdSale.invoice_number}.`,
        beforeState: { unit_price: line.cataloguePrice },
        afterState: { unit_price: line.unitPrice },
      });
    }
  }

  for (const pay of paymentPlan.normalizedPayments) {
    await client.query(
      `INSERT INTO sale_payments (sale_id, payment_method, amount, reference, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [createdSale.id, pay.payment_method, pay.amount, pay.reference, pay.notes, actor.id]
    );
  }

  await writeAuditLog(client, {
    actorId: actor.id,
    actorName: actor.full_name,
    approvedBy: calc.approvedByUserId,
    action: 'SALE_COMPLETED',
    entityType: 'sale',
    entityId: createdSale.id,
    summary: `Completed POS invoice ${createdSale.invoice_number} for Rs.${Number(calc.grandTotal).toFixed(2)} (${paymentPlan.paymentStatus}).`,
    afterState: {
      invoice_number: createdSale.invoice_number,
      grand_total: calc.grandTotal,
      paid_amount: paymentPlan.paidAmount,
      balance_due: paymentPlan.balanceDue,
      primary_payment_method: paymentPlan.primaryMethod,
    },
  });

  if (customer) {
    const newBal = round2(Number(customer.outstanding_balance) + paymentPlan.balanceDue);
    const newSpent = round2(Number(customer.total_spent) + calc.grandTotal);
    await client.query(
      `UPDATE customers SET
         outstanding_balance = $2,
         total_spent = $3,
         total_visits = total_visits + 1,
         last_purchase_at = $4,
         updated_at = NOW()
       WHERE id = $1`,
      [customer.id, newBal, newSpent, createdSale.sale_date]
    );

    if (paymentPlan.balanceDue > 0) {
      await client.query(
        `INSERT INTO customer_ledger
          (customer_id, entry_type, debit_amount, credit_amount, balance_after, payment_method,
           reference_type, reference_id, reference_number, notes, created_by)
         VALUES ($1,'sale_credit',$2,0,$3,'credit','sale',$4,$5,'Unpaid invoice balance',$6)`,
        [customer.id, paymentPlan.balanceDue, newBal, createdSale.id, createdSale.invoice_number, actor.id]
      );
    }
  }
}


async function recordInvoicePayment(saleId, payload = {}, actor) {
  assertNoSensitiveCardCredentials(payload);
  const amount = round2(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.');
  }
  const method = String(payload.payment_method || 'cash').toLowerCase();

  const out = await db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM sale_payments WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { idempotentReplay: true, change_due: 0 };
    }

    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    const sale = saleRes.rows[0];
    if (!sale) throw new NotFoundError('Invoice not found.');
    if (sale.status === 'cancelled') throw new ConflictError('Cannot record payment on a cancelled invoice.');
    const currentDue = round2(sale.balance_due);
    if (currentDue <= 0) throw new ConflictError('This invoice is already fully paid.');

    if (amount > currentDue + 0.009 && method !== 'cash') {
      throw new ValidationError(
        `Non-cash payment (Rs.${amount.toFixed(2)}) cannot exceed remaining invoice balance (Rs.${currentDue.toFixed(2)}).`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const applied = round2(Math.min(currentDue, amount));
    const changeDue = method === 'cash' ? round2(Math.max(0, amount - applied)) : 0;
    const nextPaid = round2(Number(sale.paid_amount) + applied);
    const nextDue = round2(currentDue - applied);
    const nextStatus = nextDue <= 0 ? 'paid' : 'partial';

    await client.query(
      `INSERT INTO sale_payments (sale_id, payment_method, amount, reference, notes, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [saleId, method, applied, String(payload.reference || '').trim(), String(payload.notes || '').trim(), payload.idempotency_key || null, actor.id]
    );
    await client.query(
      'UPDATE sales SET paid_amount = $2, balance_due = $3, payment_status = $4, updated_at = NOW() WHERE id = $1',
      [saleId, nextPaid, nextDue, nextStatus]
    );

    if (sale.customer_id) {
      const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [sale.customer_id]);
      const cust = custRes.rows[0];
      if (cust) {
        const nextCustBal = round2(Number(cust.outstanding_balance) - applied);
        await client.query('UPDATE customers SET outstanding_balance = $2, updated_at = NOW() WHERE id = $1', [cust.id, nextCustBal]);
        await client.query(
          `INSERT INTO customer_ledger
            (customer_id, entry_type, debit_amount, credit_amount, balance_after, payment_method, reference_type, reference_id, reference_number, notes, created_by)
           VALUES ($1,'payment_received',0,$2,$3,$4,'sale',$5,$6,'Invoice balance settlement',$7)`,
          [cust.id, applied, nextCustBal, method, sale.id, sale.invoice_number, actor.id]
        );
      }
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'INVOICE_PAYMENT_RECORDED',
      entityType: 'sale',
      entityId: saleId,
      summary: `Recorded Rs.${applied.toFixed(2)} (${method}) against invoice ${sale.invoice_number}. Remaining due: Rs.${nextDue.toFixed(2)}.`,
    });

    return { idempotentReplay: false, change_due: changeDue };
  });

  const updatedSale = await getSaleById(saleId, actor);
  return { ...updatedSale, change_due: out.change_due, idempotentReplay: out.idempotentReplay };
}

async function getSalesSummary(filters = {}) {
  const conds = [];
  const params = [];
  if (filters.from) { params.push(new Date(filters.from)); conds.push(`sale_date >= $${params.length}`); }
  if (filters.to) { params.push(new Date(filters.to)); conds.push(`sale_date <= $${params.length}`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const [kpiRes, cnRes] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE status <> 'cancelled')::int AS total_invoices,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
         COALESCE(SUM(grand_total) FILTER (WHERE status <> 'cancelled'), 0)::numeric(14,2) AS gross_sales,
         COALESCE(SUM(paid_amount) FILTER (WHERE status <> 'cancelled'), 0)::numeric(14,2) AS total_collected,
         COALESCE(SUM(balance_due) FILTER (WHERE status <> 'cancelled'), 0)::numeric(14,2) AS balance_due_total,
         COALESCE(SUM(returned_total) FILTER (WHERE status <> 'cancelled'), 0)::numeric(14,2) AS returned_total
       FROM sales ${where}`,
      params
    ),
    db.query('SELECT COUNT(*)::int AS credit_notes_count FROM credit_notes'),
  ]);

  return {
    ...kpiRes.rows[0],
    credit_notes_count: cnRes.rows[0]?.credit_notes_count || 0,
  };
}

async function listActivePaymentMethods() {
  const res = await db.query('SELECT * FROM payment_methods WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC');
  return res.rows;
}

async function listSales(filters = {}, user) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 25));
  const conds = [];
  const params = [];

  if (filters.customer_id) { params.push(filters.customer_id); conds.push(`customer_id = $${params.length}`); }
  if (filters.payment_status) { params.push(filters.payment_status); conds.push(`payment_status = $${params.length}`); }
  if (filters.status) { params.push(filters.status); conds.push(`status = $${params.length}`); }
  if (filters.payment_method) { params.push(filters.payment_method); conds.push(`primary_payment_method = $${params.length}`); }
  if (filters.from) { params.push(new Date(filters.from)); conds.push(`sale_date >= $${params.length}`); }
  if (filters.to) { params.push(new Date(filters.to)); conds.push(`sale_date <= $${params.length}`); }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(invoice_number ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_phone ILIKE $${idx})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM sales ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);
  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT * FROM sales ${where} ORDER BY sale_date DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: stripFinancialFields(res.rows, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function sendInvoiceOverWhatsapp(saleId, actor = null, customIdempotencyKey = '') {
  const sale = await getSaleById(saleId, { role_key: 'owner', is_active: true, permissions: {} });
  if (!sale.customer_phone) {
    throw new ValidationError('Invoice does not have a customer phone number for WhatsApp delivery.');
  }
  const shop = await getShopSettings();
  const pdfBuffer = await generateSaleInvoicePdf(sale, shop);
  const tplRes = await db.query(
    `SELECT * FROM whatsapp_templates WHERE purpose = 'invoice_pdf' AND status = 'approved' ORDER BY is_default DESC LIMIT 1`
  );
  const tpl = tplRes.rows[0];
  return dispatchWhatsappMessage({
    customerId: sale.customer_id,
    recipientPhone: sale.customer_phone,
    recipientName: sale.customer_name,
    purpose: 'invoice_pdf',
    templateName: tpl?.meta_template_name || 'retail_invoice_receipt',
    languageCode: tpl?.language_code || 'en',
    bodyVariables: [sale.customer_name || 'Customer', shop.shop_name, sale.invoice_number, Number(sale.grand_total).toFixed(2)],
    pdfBuffer: tpl?.has_document_header !== false ? pdfBuffer : null,
    pdfFilename: `${sale.invoice_number}.pdf`,
    referenceType: 'sale',
    referenceId: sale.id,
    idempotencyKey: customIdempotencyKey || `invoice:${sale.id}`,
    actor,
  });
}

module.exports = {
  previewPosSale,
  createPosSale,
  getSaleById,
  listSales,
  getSalesSummary,
  listActivePaymentMethods,
  recordInvoicePayment,
  sendInvoiceOverWhatsapp,
};

