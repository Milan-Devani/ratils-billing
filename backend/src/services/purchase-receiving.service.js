'use strict';

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { round2, round3 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

function computeWeightedAverageCost(oldQty, oldAvgCost, addedQty, incomingUnitCost) {
  const qOld = Number(oldQty) || 0;
  const cOld = Number(oldAvgCost) || 0;
  const qIn = Number(addedQty) || 0;
  const cIn = Number(incomingUnitCost) || 0;
  if (qIn <= 0) return round2(cOld);
  if (qOld <= 0) return round2(cIn);
  return round2((qOld * cOld + qIn * cIn) / (qOld + qIn));
}

async function assertUniqueSupplierInvoice(client, supplierId, invoiceNumber, excludePurchaseId = null) {
  const cleanInv = String(invoiceNumber || '').trim();
  if (!cleanInv) return;
  const params = excludePurchaseId ? [supplierId, cleanInv, excludePurchaseId] : [supplierId, cleanInv];
  const dup = await client.query(
    `SELECT id, purchase_number FROM purchases
     WHERE supplier_id = $1 AND UPPER(supplier_invoice_number) = UPPER($2) AND status <> 'cancelled'
     ${excludePurchaseId ? 'AND id <> $3' : ''} LIMIT 1`,
    params
  );
  if (dup.rows[0]) {
    throw new ConflictError(
      `Supplier invoice "${cleanInv}" is already recorded (${dup.rows[0].purchase_number}).`,
      'DUPLICATE_SUPPLIER_INVOICE'
    );
  }
}

async function receivePurchaseItems(purchaseId, payload = {}, actor) {
  const reqItems = Array.isArray(payload.items) ? payload.items : [];

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM purchase_receipts WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { receipt: dup.rows[0], idempotentReplay: true };
    }

    const purRes = await client.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [purchaseId]);
    const purchase = purRes.rows[0];
    if (!purchase) throw new NotFoundError('Purchase order / bill not found.');
    if (purchase.status === 'cancelled') {
      throw new ConflictError('Cannot receive goods against a cancelled purchase order.', 'PURCHASE_CANCELLED');
    }
    if (purchase.status === 'received' || purchase.status === 'returned') {
      throw new ConflictError('All items on this purchase have already been fully received.', 'ALREADY_RECEIVED');
    }

    const supRes = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [purchase.supplier_id]);
    const supplier = supRes.rows[0];

    let nextSupplierInv = purchase.supplier_invoice_number;
    if (payload.supplier_invoice_number !== undefined && String(payload.supplier_invoice_number).trim()) {
      nextSupplierInv = String(payload.supplier_invoice_number).trim();
      await assertUniqueSupplierInvoice(client, supplier.id, nextSupplierInv, purchase.id);
    }

    const pItemsRes = await client.query('SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY id FOR UPDATE', [purchaseId]);
    const pItems = pItemsRes.rows;
    const pItemMap = new Map(pItems.map((r) => [r.id, r]));

    // Default to receiving all remaining quantities if items[] not explicitly passed
    const effectiveLines = reqItems.length
      ? reqItems
      : pItems
          .map((pi) => ({ purchase_item_id: pi.id, receive_qty: round3(Number(pi.quantity) - Number(pi.received_qty)) }))
          .filter((x) => x.receive_qty > 0);

    if (!effectiveLines.length) {
      throw new ValidationError('Enter at least one positive quantity to receive.');
    }

    const varIds = [...new Set(effectiveLines.map((l) => pItemMap.get(l.purchase_item_id)?.variant_id).filter(Boolean))].sort();
    const varRes = await client.query(
      `SELECT v.*, p.track_inventory
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[]) ORDER BY v.id FOR UPDATE OF v`,
      [varIds]
    );
    const varMap = new Map(varRes.rows.map((r) => [r.id, r]));

    let sumLineValues = 0;
    const prepared = [];
    for (const rLine of effectiveLines) {
      const pItem = pItemMap.get(rLine.purchase_item_id);
      if (!pItem) throw new NotFoundError('Purchase line item not found.');
      const recQty = round3(Number(rLine.receive_qty ?? rLine.quantity));
      const remaining = round3(Number(pItem.quantity) - Number(pItem.received_qty));
      if (!Number.isFinite(recQty) || recQty <= 0) {
        throw new ValidationError(`Received quantity for "${pItem.product_name}" must be greater than zero.`);
      }
      if (recQty > remaining) {
        throw new ConflictError(
          `Cannot receive ${recQty} of "${pItem.product_name}"; only ${remaining} remaining on order.`,
          'EXCEEDS_REMAINING_QTY'
        );
      }
      const ratio = recQty / Number(pItem.quantity);
      const lineValue = round2(Number(pItem.line_total) * ratio);
      const netUnitCost = round2(Number(pItem.taxable_amount) / Number(pItem.quantity));
      sumLineValues = round2(sumLineValues + lineValue);
      prepared.push({ pItem, recQty, lineValue, netUnitCost, nextReceivedQty: round3(Number(pItem.received_qty) + recQty) });
    }

    return commitGoodsReceipt(client, {
      purchase, supplier, pItems, prepared, varMap, sumLineValues, nextSupplierInv, payload, actor,
    });
  });
}

async function commitGoodsReceipt(client, ctx) {
  const { purchase, supplier, pItems, prepared, varMap, sumLineValues, nextSupplierInv, payload, actor } = ctx;
  const grnNumber = await nextDocumentNumber(client, 'grn', 'GRN');

  const recMap = new Map(prepared.map((x) => [x.pItem.id, x.nextReceivedQty]));
  const allFullyReceived = pItems.every((pi) => {
    const nextRec = recMap.has(pi.id) ? recMap.get(pi.id) : Number(pi.received_qty);
    return round3(nextRec) >= round3(pi.quantity);
  });

  const nextStatus = allFullyReceived ? 'received' : 'partially_received';
  const receiptValue = allFullyReceived
    ? round2(Math.max(0, Number(purchase.grand_total) - Number(purchase.received_total)))
    : round2(sumLineValues);

  const insGrn = await client.query(
    `INSERT INTO purchase_receipts
      (receipt_number, purchase_id, supplier_invoice_number, received_value, notes, idempotency_key, received_by, received_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      grnNumber, purchase.id, nextSupplierInv || '', receiptValue,
      String(payload.notes || '').trim(), payload.idempotency_key || null,
      actor.id, actor.full_name,
    ]
  );
  const receipt = insGrn.rows[0];

  for (const row of prepared) {
    await client.query('UPDATE purchase_items SET received_qty = $2 WHERE id = $1', [row.pItem.id, row.nextReceivedQty]);
    await client.query(
      `INSERT INTO purchase_receipt_items (receipt_id, purchase_item_id, variant_id, received_qty, unit_cost, line_value)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [receipt.id, row.pItem.id, row.pItem.variant_id, row.recQty, row.pItem.unit_cost, row.lineValue]
    );

    const v = varMap.get(row.pItem.variant_id);
    const oldQty = round3(v.stock_qty);
    const newQty = v.track_inventory ? round3(oldQty + row.recQty) : oldQty;
    const newAvg = computeWeightedAverageCost(oldQty, v.weighted_avg_cost || v.purchase_price, row.recQty, row.netUnitCost);

    await client.query(
      `UPDATE product_variants SET
         stock_qty = $2, purchase_price = $3, weighted_avg_cost = $4,
         mrp = COALESCE($5, mrp), selling_price = COALESCE($6, selling_price),
         batch_number = COALESCE(NULLIF($7, ''), batch_number),
         expiry_date = COALESCE($8, expiry_date), updated_at = NOW()
       WHERE id = $1`,
      [v.id, newQty, row.netUnitCost, newAvg, row.pItem.new_mrp, row.pItem.new_selling_price, row.pItem.batch_number, row.pItem.expiry_date]
    );

    if (Number(v.purchase_price) !== Number(row.netUnitCost)) {
      await client.query(
        `INSERT INTO price_history (variant_id, old_purchase_price, new_purchase_price, old_selling_price, new_selling_price, old_mrp, new_mrp, reason, changed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'purchase_receipt',$8)`,
        [v.id, v.purchase_price, row.netUnitCost, v.selling_price, row.pItem.new_selling_price ?? v.selling_price, v.mrp, row.pItem.new_mrp ?? v.mrp, actor.id]
      );
    }

    if (v.track_inventory) {
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,'purchase',$2,$3,$4,$5,'purchase_receipt',$6,$7,$8,$9,$10)`,
        [v.id, row.recQty, oldQty, newQty, row.netUnitCost, receipt.id, grnNumber, `GRN ${grnNumber} (${purchase.purchase_number})`, actor.id, actor.full_name]
      );
    }
    v.stock_qty = newQty;
    v.weighted_avg_cost = newAvg;
  }

  const nextRecTotal = round2(Number(purchase.received_total) + receiptValue);
  const nextDue = round2(Number(purchase.balance_due) + receiptValue);
  const paidAmt = round2(purchase.paid_amount);
  const nextPayStatus = nextDue <= 0 && nextRecTotal > 0 ? 'paid' : paidAmt > 0 ? 'partial' : 'unpaid';

  const updPur = await client.query(
    `UPDATE purchases SET
       status = $2, supplier_invoice_number = $3,
       supplier_invoice_date = COALESCE($4, supplier_invoice_date),
       received_total = $5, balance_due = $6, payment_status = $7, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [purchase.id, nextStatus, nextSupplierInv || '', payload.supplier_invoice_date || null, nextRecTotal, nextDue, nextPayStatus]
  );

  if (receiptValue > 0) {
    const newPayable = round2(Number(supplier.payable_balance) + receiptValue);
    const newTotPur = round2(Number(supplier.total_purchased) + receiptValue);
    await client.query('UPDATE suppliers SET payable_balance = $2, total_purchased = $3, updated_at = NOW() WHERE id = $1', [supplier.id, newPayable, newTotPur]);
    await client.query(
      `INSERT INTO supplier_ledger
        (supplier_id, entry_type, credit_amount, debit_amount, balance_after, payment_method, reference_type, reference_id, reference_number, notes, created_by)
       VALUES ($1,'purchase_bill',$2,0,$3,'credit','purchase',$4,$5,$6,$7)`,
      [supplier.id, receiptValue, newPayable, purchase.id, grnNumber, `Stock received on ${purchase.purchase_number}`, actor.id]
    );
  }

  await writeAuditLog(client, {
    actorId: actor.id, actorName: actor.full_name, action: 'PURCHASE_RECEIVED',
    entityType: 'purchase', entityId: purchase.id,
    summary: `Received stock (${grnNumber}) against ${purchase.purchase_number} -> status: ${nextStatus}.`,
  });

  return { receipt, purchase: updPur.rows[0] };
}


async function recordPurchasePayment(purchaseId, payload = {}, actor) {
  const amount = round2(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.');
  }

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM purchase_payments WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { payment: dup.rows[0], idempotentReplay: true };
    }

    const purRes = await client.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [purchaseId]);
    const purchase = purRes.rows[0];
    if (!purchase) throw new NotFoundError('Purchase bill not found.');
    if (['draft', 'ordered', 'cancelled'].includes(purchase.status)) {
      throw new ConflictError('Receive goods on this purchase order before recording bill payments.', 'PURCHASE_NOT_RECEIVED');
    }

    const due = round2(purchase.balance_due);
    if (amount > due) {
      throw new ValidationError(
        `Payment of ₹${amount.toFixed(2)} exceeds purchase outstanding balance of ₹${due.toFixed(2)}.`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const supRes = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [purchase.supplier_id]);
    const supplier = supRes.rows[0];
    const paidAt = payload.paid_at ? new Date(payload.paid_at) : new Date();

    const payIns = await client.query(
      `INSERT INTO purchase_payments (purchase_id, amount, payment_method, reference, notes, paid_at, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        purchaseId, amount, payload.payment_method || 'cash',
        String(payload.reference || '').trim(), String(payload.notes || '').trim(),
        paidAt, payload.idempotency_key || null, actor.id,
      ]
    );

    const nextPaid = round2(Number(purchase.paid_amount) + amount);
    const nextDue = round2(due - amount);
    const nextStatus = nextDue <= 0 ? 'paid' : 'partial';

    const updPur = await client.query(
      'UPDATE purchases SET paid_amount = $2, balance_due = $3, payment_status = $4, updated_at = NOW() WHERE id = $1 RETURNING *',
      [purchaseId, nextPaid, nextDue, nextStatus]
    );

    const newSupPayable = round2(Number(supplier.payable_balance) - amount);
    await client.query('UPDATE suppliers SET payable_balance = $2, updated_at = NOW() WHERE id = $1', [supplier.id, newSupPayable]);
    await client.query(
      `INSERT INTO supplier_ledger
        (supplier_id, entry_type, credit_amount, debit_amount, balance_after, payment_method, reference_type, reference_id, reference_number, notes, created_by, created_at)
       VALUES ($1,'payment_made',0,$2,$3,$4,'purchase',$5,$6,$7,$8,$9)`,
      [
        supplier.id, amount, newSupPayable, payload.payment_method || 'cash',
        purchaseId, purchase.purchase_number,
        String(payload.notes || `Payment against ${purchase.purchase_number}`).trim(),
        actor.id, paidAt,
      ]
    );

    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: 'PURCHASE_PAYMENT_RECORDED',
      entityType: 'purchase', entityId: purchaseId,
      summary: `Paid ₹${amount.toFixed(2)} against ${purchase.purchase_number} (${nextStatus}).`,
    });

    return { payment: payIns.rows[0], purchase: updPur.rows[0], supplier_payable_balance: newSupPayable };
  });
}

async function cancelPurchaseOrder(purchaseId, payload = {}, actor) {
  return db.withTransaction(async (client) => {
    const purRes = await client.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [purchaseId]);
    const purchase = purRes.rows[0];
    if (!purchase) throw new NotFoundError('Purchase order not found.');
    if (purchase.status === 'cancelled') return purchase;
    if (!['draft', 'ordered'].includes(purchase.status) || Number(purchase.received_total) > 0) {
      throw new ConflictError('Received purchases cannot be cancelled directly; issue a Purchase Return instead.', 'CANNOT_CANCEL_RECEIVED');
    }

    const upd = await client.query(
      `UPDATE purchases SET status = 'cancelled', notes = CONCAT(notes, $2), updated_at = NOW() WHERE id = $1 RETURNING *`,
      [purchaseId, payload.reason ? ` [Cancelled: ${String(payload.reason).trim()}]` : '']
    );
    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: 'PURCHASE_CANCELLED',
      entityType: 'purchase', entityId: purchaseId, summary: `Cancelled unreceived purchase order ${purchase.purchase_number}.`,
    });
    return upd.rows[0];
  });
}


function renderPurchaseReceiptHtml(p, shop = {}) {
  const rowsHtml = (p.items || [])
    .map(
      (i) => `<tr>
        <td>${i.product_name} ${i.variant_name ? `(${i.variant_name})` : ''}<br/><small>${i.sku}</small></td>
        <td style="text-align:right">${Number(i.quantity)}</td>
        <td style="text-align:right">${Number(i.received_qty)}</td>
        <td style="text-align:right">₹${Number(i.unit_cost).toFixed(2)}</td>
        <td style="text-align:right">${Number(i.gst_rate)}%</td>
        <td style="text-align:right">₹${Number(i.line_total).toFixed(2)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"/><title>${p.purchase_number}</title>
  <style>body{font-family:system-ui,sans-serif;padding:24px;color:#14181F}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #E5E2DC;padding:8px;font-size:13px}th{background:#F8F7F4;text-align:left}.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #0F6B4E;padding-bottom:12px}</style>
  </head><body>
  <div class="hdr"><div><h2 style="margin:0">${shop.shop_name || 'Retail Store'}</h2><div>${shop.gstin ? `GSTIN: ${shop.gstin}` : ''}</div></div>
  <div style="text-align:right"><strong>${p.status === 'draft' || p.status === 'ordered' ? 'PURCHASE ORDER' : 'PURCHASE BILL / GRN'}</strong><br/>No: ${p.purchase_number}<br/>Status: ${String(p.status).toUpperCase()}</div></div>
  <p><strong>Supplier:</strong> ${p.supplier_name} (${p.supplier_phone || ''}) ${p.supplier_gstin ? `• GSTIN: ${p.supplier_gstin}` : ''}<br/>
  <strong>Supplier Invoice:</strong> ${p.supplier_invoice_number || 'Pending'} • <strong>Date:</strong> ${new Date(p.purchase_date).toLocaleDateString('en-IN')}</p>
  <table><thead><tr><th>Item</th><th style="text-align:right">Ordered</th><th style="text-align:right">Received</th><th style="text-align:right">Unit Cost</th><th style="text-align:right">GST</th><th style="text-align:right">Total</th></tr></thead><tbody>${rowsHtml}</tbody></table>
  <div style="margin-top:16px;text-align:right;font-size:14px">
    <div>Taxable: ₹${Number(p.taxable_amount).toFixed(2)} | GST: ₹${Number(p.tax_amount).toFixed(2)} | Charges: ₹${(Number(p.freight_charges || 0) + Number(p.other_charges || 0)).toFixed(2)}</div>
    <div style="font-size:18px;font-weight:700;margin-top:4px">Grand Total: ₹${Number(p.grand_total).toFixed(2)}</div>
    <div>Received Value: ₹${Number(p.received_total || 0).toFixed(2)} | Paid: ₹${Number(p.paid_amount).toFixed(2)} | Balance Due: ₹${Number(p.balance_due).toFixed(2)} (${String(p.payment_status).toUpperCase()})</div>
  </div></body></html>`;
}

module.exports = {
  assertUniqueSupplierInvoice,
  receivePurchaseItems,
  recordPurchasePayment,
  cancelPurchaseOrder,
  renderPurchaseReceiptHtml,
};

