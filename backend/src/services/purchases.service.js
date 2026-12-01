'use strict';

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { isInterStateSupply, splitGstAmount } = require('../domain/gst');
const { round2, round3, roundSaleTotal } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

/**
 * Documented Weighted-Average Historical Cost Formula:
 * When Q_old > 0: C_new = round2(((Q_old * C_old) + (Q_in * C_in)) / (Q_old + Q_in))
 * When Q_old <= 0: C_new = C_in
 */
function computeWeightedAverageCost(oldQty, oldAvgCost, addedQty, incomingUnitCost) {
  const qOld = Number(oldQty) || 0;
  const cOld = Number(oldAvgCost) || 0;
  const qIn = Number(addedQty) || 0;
  const cIn = Number(incomingUnitCost) || 0;
  if (qIn <= 0) return round2(cOld);
  if (qOld <= 0) return round2(cIn);
  return round2((qOld * cOld + qIn * cIn) / (qOld + qIn));
}

async function listPurchases(filters = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 25));
  const conds = [];
  const params = [];

  if (filters.supplier_id) {
    params.push(filters.supplier_id);
    conds.push(`p.supplier_id = $${params.length}`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conds.push(`p.status = $${params.length}`);
  }
  if (filters.payment_status && filters.payment_status !== 'all') {
    params.push(filters.payment_status);
    conds.push(`p.payment_status = $${params.length}`);
  }
  if (filters.from) {
    params.push(new Date(filters.from));
    conds.push(`p.purchase_date >= $${params.length}`);
  }
  if (filters.to) {
    params.push(new Date(filters.to));
    conds.push(`p.purchase_date <= $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(p.purchase_number ILIKE $${idx} OR p.supplier_invoice_number ILIKE $${idx} OR s.name ILIKE $${idx})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.gstin AS supplier_gstin
     FROM purchases p
     JOIN suppliers s ON s.id = p.supplier_id
     ${where}
     ORDER BY p.purchase_date DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: res.rows,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function getPurchaseById(purchaseId) {
  const purRes = await db.query(
    `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone, s.gstin AS supplier_gstin, s.address AS supplier_address
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = $1`,
    [purchaseId]
  );
  if (!purRes.rows[0]) throw new NotFoundError('Purchase bill not found.');

  const [itemsRes, payRes, retRes, grnRes] = await Promise.all([
    db.query('SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY product_name ASC', [purchaseId]),
    db.query('SELECT * FROM purchase_payments WHERE purchase_id = $1 ORDER BY paid_at ASC', [purchaseId]),
    db.query('SELECT * FROM purchase_returns WHERE purchase_id = $1 ORDER BY return_date DESC', [purchaseId]),
    db.query('SELECT * FROM purchase_receipts WHERE purchase_id = $1 ORDER BY received_at DESC', [purchaseId]),
  ]);

  return {
    ...purRes.rows[0],
    items: itemsRes.rows,
    payments: payRes.rows,
    returns: retRes.rows,
    receipts: grnRes.rows,
  };
}

async function createPurchase(payload = {}, actor) {
  if (!payload.supplier_id) throw new ValidationError('Supplier is required.');
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (!rawItems.length) throw new ValidationError('Add at least one product variant to the purchase bill.');

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const existing = await client.query('SELECT * FROM purchases WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (existing.rows[0]) return { ...existing.rows[0], idempotentReplay: true };
    }

    const [shopRes, supRes] = await Promise.all([
      client.query('SELECT * FROM shop_settings WHERE id = 1'),
      client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [payload.supplier_id]),
    ]);
    const shop = shopRes.rows[0];
    const supplier = supRes.rows[0];
    if (!supplier) throw new NotFoundError('Supplier not found.');

    const sortedIds = [...new Set(rawItems.map((i) => i.variant_id))].sort();
    const varRes = await client.query(
      `SELECT v.*, p.name AS product_name, p.hsn_code AS prod_hsn, p.gst_rate AS prod_gst, p.track_inventory
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[]) ORDER BY v.id FOR UPDATE OF v`,
      [sortedIds]
    );
    const variantMap = new Map(varRes.rows.map((r) => [r.id, r]));
    const interState = isInterStateSupply(shop.state_code || shop.state, supplier.state_code || supplier.state, supplier.gstin);
    const purchaseDate = payload.purchase_date ? new Date(payload.purchase_date) : new Date();
    const purchaseNumber = await nextDocumentNumber(client, 'purchase', shop.purchase_prefix || 'PUR', purchaseDate);

    let subtotal = 0, totalDiscount = 0, totalTaxable = 0, totalCgst = 0, totalSgst = 0, totalIgst = 0, totalTax = 0;

    const preparedLines = rawItems.map((item) => {
      const v = variantMap.get(item.variant_id);
      if (!v) throw new NotFoundError(`Variant ${item.variant_id} not found.`);
      const qty = round3(item.quantity);
      const unitCost = round2(item.unit_cost);
      const disc = round2(item.discount_amount || 0);
      if (qty <= 0 || unitCost < 0) throw new ValidationError(`Invalid qty/cost for ${v.product_name}.`);

      const grossBase = round2(qty * unitCost);
      const taxable = round2(Math.max(0, grossBase - disc));
      const gstRate = shop.gst_enabled ? Number(item.gst_rate ?? v.prod_gst ?? 0) : 0;
      const split = splitGstAmount(round2((taxable * gstRate) / 100), interState);
      const lineTotal = round2(taxable + split.total);
      const netUnitCost = round2(taxable / qty);

      subtotal = round2(subtotal + grossBase);
      totalDiscount = round2(totalDiscount + disc);
      totalTaxable = round2(totalTaxable + taxable);
      totalCgst = round2(totalCgst + split.cgst);
      totalSgst = round2(totalSgst + split.sgst);
      totalIgst = round2(totalIgst + split.igst);
      totalTax = round2(totalTax + split.total);

      return {
        v, qty, unitCost, netUnitCost, disc, taxable, gstRate, split, lineTotal,
        hsnCode: String(item.hsn_code ?? v.prod_hsn ?? '').trim(),
        newMrp: item.new_mrp != null ? round2(item.new_mrp) : null,
        newSellingPrice: item.new_selling_price != null ? round2(item.new_selling_price) : null,
        batchNumber: String(item.batch_number || '').trim(),
        expiryDate: item.expiry_date || null,
      };
    });

    const freight = round2(payload.freight_charges || 0);
    const { total: grandTotal, roundOff } = roundSaleTotal(round2(totalTaxable + totalTax + freight), shop.round_off_enabled);
    const paidAmount = round2(Math.min(grandTotal, Math.max(0, Number(payload.paid_amount ?? 0))));
    const balanceDue = round2(grandTotal - paidAmount);
    const paymentStatus = balanceDue <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    const insPur = await client.query(
      `INSERT INTO purchases
        (purchase_number, supplier_id, supplier_invoice_number, supplier_invoice_date, purchase_date,
         place_of_supply, is_inter_state, itc_eligible, subtotal, discount_amount, taxable_amount,
         cgst_amount, sgst_amount, igst_amount, tax_amount, freight_charges, round_off,
         grand_total, paid_amount, balance_due, payment_status, attachment_url, notes, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *`,
      [
        purchaseNumber, supplier.id, String(payload.supplier_invoice_number || '').trim(),
        payload.supplier_invoice_date || null, purchaseDate, supplier.state || shop.state,
        interState, payload.itc_eligible !== false && supplier.gst_type === 'regular',
        subtotal, totalDiscount, totalTaxable, totalCgst, totalSgst, totalIgst, totalTax,
        freight, roundOff, grandTotal, paidAmount, balanceDue, paymentStatus,
        String(payload.attachment_url || '').trim(), String(payload.notes || '').trim(),
        payload.idempotency_key || null, actor.id,
      ]
    );
    const purchase = insPur.rows[0];

    await commitPurchaseLinesAndLedger(client, { purchase, preparedLines, supplier, paidAmount, balanceDue, grandTotal, payload, actor });
    return purchase;
  });
}


async function commitPurchaseLinesAndLedger(
  client,
  { purchase, preparedLines, supplier, paidAmount, balanceDue, grandTotal, payload, actor }
) {
  for (const line of preparedLines) {
    await client.query(
      `INSERT INTO purchase_items
        (purchase_id, product_id, variant_id, product_name, variant_name, sku, hsn_code,
         quantity, unit_cost, discount_amount, taxable_amount, gst_rate, cgst_amount,
         sgst_amount, igst_amount, tax_amount, line_total, new_mrp, new_selling_price, batch_number, expiry_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [
        purchase.id, line.v.product_id, line.v.id, line.v.product_name, line.v.variant_name,
        line.v.sku, line.hsnCode, line.qty, line.unitCost, line.disc, line.taxable,
        line.gstRate, line.split.cgst, line.split.sgst, line.split.igst, line.split.total,
        line.lineTotal, line.newMrp, line.newSellingPrice, line.batchNumber, line.expiryDate,
      ]
    );

    const oldQty = round3(line.v.stock_qty);
    const newQty = line.v.track_inventory ? round3(oldQty + line.qty) : oldQty;
    const newAvgCost = computeWeightedAverageCost(
      oldQty,
      line.v.weighted_avg_cost || line.v.purchase_price,
      line.qty,
      line.netUnitCost
    );

    await client.query(
      `UPDATE product_variants SET
         stock_qty=$2, purchase_price=$3, weighted_avg_cost=$4,
         mrp=COALESCE($5, mrp), selling_price=COALESCE($6, selling_price),
         batch_number=COALESCE(NULLIF($7, ''), batch_number),
         expiry_date=COALESCE($8, expiry_date), updated_at=NOW()
       WHERE id=$1`,
      [line.v.id, newQty, line.netUnitCost, newAvgCost, line.newMrp, line.newSellingPrice, line.batchNumber, line.expiryDate]
    );

    if (line.v.track_inventory) {
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,'purchase',$2,$3,$4,$5,'purchase',$6,$7,$8,$9,$10)`,
        [
          line.v.id, line.qty, oldQty, newQty, line.netUnitCost, purchase.id,
          purchase.purchase_number, `Supplier bill ${payload.supplier_invoice_number || purchase.purchase_number}`,
          actor.id, actor.full_name,
        ]
      );
    }
    line.v.stock_qty = newQty;
    line.v.weighted_avg_cost = newAvgCost;
  }

  if (paidAmount > 0) {
    await client.query(
      `INSERT INTO purchase_payments (purchase_id, amount, payment_method, reference, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [purchase.id, paidAmount, payload.payment_method || 'cash', String(payload.payment_reference || '').trim(), actor.id]
    );
  }

  const newPayable = round2(Number(supplier.payable_balance) + balanceDue);
  const newTotalPurchased = round2(Number(supplier.total_purchased) + grandTotal);
  await client.query(
    'UPDATE suppliers SET payable_balance=$2, total_purchased=$3, updated_at=NOW() WHERE id=$1',
    [supplier.id, newPayable, newTotalPurchased]
  );

  await client.query(
    `INSERT INTO supplier_ledger
      (supplier_id, entry_type, credit_amount, debit_amount, balance_after, payment_method,
       reference_type, reference_id, reference_number, notes, created_by)
     VALUES ($1,'purchase_bill',$2,$3,$4,$5,'purchase',$6,$7,'Purchase bill recorded',$8)`,
    [supplier.id, grandTotal, paidAmount, newPayable, payload.payment_method || 'credit', purchase.id, purchase.purchase_number, actor.id]
  );

  await writeAuditLog(client, {
    actorId: actor.id, actorName: actor.full_name, action: 'PURCHASE_CREATED',
    entityType: 'purchase', entityId: purchase.id,
    summary: `Recorded purchase ${purchase.purchase_number} from "${supplier.name}" for Rs.${grandTotal.toFixed(2)}.`,
  });
}


async function createPurchaseReturn(purchaseId, payload = {}, actor) {
  const reqItems = Array.isArray(payload.items) ? payload.items : [];
  if (!reqItems.length) throw new ValidationError('Select at least one purchase item to return.');

  return db.withTransaction(async (client) => {
    const purRes = await client.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [purchaseId]);
    const purchase = purRes.rows[0];
    if (!purchase) throw new NotFoundError('Purchase bill not found.');

    const shopRes = await client.query('SELECT * FROM shop_settings WHERE id = 1');
    const shop = shopRes.rows[0];
    const supRes = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [purchase.supplier_id]);
    const supplier = supRes.rows[0];

    const pItemsRes = await client.query('SELECT * FROM purchase_items WHERE purchase_id = $1 FOR UPDATE', [purchaseId]);
    const pItemMap = new Map(pItemsRes.rows.map((r) => [r.id, r]));

    const returnNumber = await nextDocumentNumber(client, 'purchase_return', shop.purchase_return_prefix || 'PRN');
    let subtotal = 0, cgst = 0, sgst = 0, igst = 0, taxTotal = 0, totalAmount = 0;

    const prepared = [];
    for (const rLine of reqItems) {
      const pItem = pItemMap.get(rLine.purchase_item_id);
      if (!pItem) throw new NotFoundError('Purchase line item not found.');
      const qty = round3(rLine.quantity);
      const maxReturnable = round3(Number(pItem.quantity) - Number(pItem.returned_qty));
      if (qty <= 0 || qty > maxReturnable) {
        throw new ConflictError(`Return quantity (${qty}) exceeds returnable quantity (${maxReturnable}) for ${pItem.product_name}.`, 'EXCEEDS_PURCHASED_QTY');
      }
      const ratio = qty / Number(pItem.quantity);
      const lineSub = round2(Number(pItem.taxable_amount) * ratio);
      const split = splitGstAmount(round2(Number(pItem.tax_amount) * ratio), purchase.is_inter_state);
      const lineTot = round2(lineSub + split.total);

      subtotal = round2(subtotal + lineSub);
      cgst = round2(cgst + split.cgst);
      sgst = round2(sgst + split.sgst);
      igst = round2(igst + split.igst);
      taxTotal = round2(taxTotal + split.total);
      totalAmount = round2(totalAmount + lineTot);
      prepared.push({ pItem, qty, lineSub, split, lineTot });
    }

    const insRet = await client.query(
      `INSERT INTO purchase_returns
        (return_number, purchase_id, supplier_id, subtotal, cgst_amount, sgst_amount, igst_amount, tax_amount, total_amount, reason, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [returnNumber, purchaseId, supplier.id, subtotal, cgst, sgst, igst, taxTotal, totalAmount, String(payload.reason || '').trim(), actor.id]
    );
    const pReturn = insRet.rows[0];

    for (const row of prepared) {
      await client.query(
        `INSERT INTO purchase_return_items (purchase_return_id, purchase_item_id, variant_id, quantity, unit_cost, tax_amount, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [pReturn.id, row.pItem.id, row.pItem.variant_id, row.qty, row.pItem.unit_cost, row.split.total, row.lineTot]
      );
      await client.query('UPDATE purchase_items SET returned_qty = returned_qty + $2 WHERE id = $1', [row.pItem.id, row.qty]);

      const vRes = await client.query('SELECT stock_qty FROM product_variants WHERE id = $1 FOR UPDATE', [row.pItem.variant_id]);
      const prevQty = round3(vRes.rows[0]?.stock_qty || 0);
      const newQty = round3(prevQty - row.qty);
      await client.query('UPDATE product_variants SET stock_qty = $2, updated_at = NOW() WHERE id = $1', [row.pItem.variant_id, newQty]);
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,'purchase_return',$2,$3,$4,$5,'purchase_return',$6,$7,$8,$9,$10)`,
        [row.pItem.variant_id, -row.qty, prevQty, newQty, row.pItem.unit_cost, pReturn.id, returnNumber, String(payload.reason || 'Supplier return'), actor.id, actor.full_name]
      );
    }

    const newPayable = round2(Number(supplier.payable_balance) - totalAmount);
    await client.query('UPDATE suppliers SET payable_balance = $2, updated_at = NOW() WHERE id = $1', [supplier.id, newPayable]);
    await client.query(
      `INSERT INTO supplier_ledger
        (supplier_id, entry_type, credit_amount, debit_amount, balance_after, reference_type, reference_id, reference_number, notes, created_by)
       VALUES ($1,'purchase_return',0,$2,$3,'purchase_return',$4,$5,$6,$7)`,
      [supplier.id, totalAmount, newPayable, pReturn.id, returnNumber, String(payload.reason || 'Purchase return debit note'), actor.id]
    );

    return pReturn;
  });
}

module.exports = {
  computeWeightedAverageCost,
  listPurchases,
  getPurchaseById,
  createPurchase,
  createPurchaseReturn,
};

