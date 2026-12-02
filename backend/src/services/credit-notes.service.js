'use strict';

// Invoice cancellation & sequential GST credit-note / return processing.
// Reverses sellable stock for 'good' returns, isolates 'damaged' returns out of sellable stock,
// reverses historical COGS accurately, and adjusts customer balances inside a single ACID transaction.

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { hasPermission, stripFinancialFields } = require('../config/permissions');
const { assertValidApproval } = require('../domain/approval-token');
const { splitGstAmount } = require('../domain/gst');
const { round2, round3, roundSaleTotal } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, ForbiddenError, NotFoundError, ConflictError } = require('../utils/errors');

async function cancelSaleInvoice(saleId, payload = {}, actor) {
  if (!hasPermission(actor, 'pos', 'cancel_invoice') && !hasPermission(actor, 'sales', 'cancel')) {
    const ap = assertValidApproval(payload.approval_token, ['cancel_invoice', 'void_sale'], actor.id);
    if (!ap) {
      throw new ForbiddenError('Cancelling an invoice requires Manager or Owner approval.', 'MANAGER_APPROVAL_REQUIRED', {
        requiredAction: 'cancel_invoice',
      });
    }
    payload._approvedBy = ap.approved_by;
  }

  return db.withTransaction(async (client) => {
    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    const sale = saleRes.rows[0];
    if (!sale) throw new NotFoundError('Invoice not found.');
    if (sale.status === 'cancelled') throw new ConflictError('This invoice is already cancelled.', 'ALREADY_CANCELLED');
    if (Number(sale.returned_total) > 0 || sale.status === 'partial_return' || sale.status === 'returned') {
      throw new ConflictError('Invoices with existing credit notes cannot be voided; issue a remaining return instead.', 'HAS_CREDIT_NOTES');
    }

    const itemsRes = await client.query('SELECT * FROM sale_items WHERE sale_id = $1', [saleId]);
    const sortedVariantIds = [...new Set(itemsRes.rows.map((r) => r.variant_id))].sort();
    const varRes = await client.query(
      `SELECT v.id, v.stock_qty, p.track_inventory
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[]) ORDER BY v.id FOR UPDATE OF v`,
      [sortedVariantIds]
    );
    const varMap = new Map(varRes.rows.map((r) => [r.id, r]));

    for (const line of itemsRes.rows) {
      const v = varMap.get(line.variant_id);
      if (v && v.track_inventory) {
        const prevQty = round3(v.stock_qty);
        const nextQty = round3(prevQty + Number(line.quantity));
        await client.query('UPDATE product_variants SET stock_qty = $2, updated_at = NOW() WHERE id = $1', [v.id, nextQty]);
        await client.query(
          `INSERT INTO stock_movements
            (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
             reference_type, reference_id, reference_number, notes, created_by, created_by_name)
           VALUES ($1,'sale_cancel',$2,$3,$4,$5,'sale',$6,$7,$8,$9,$10)`,
          [
            v.id, round3(line.quantity), prevQty, nextQty, line.unit_cost_at_sale,
            sale.id, sale.invoice_number, String(payload.reason || 'Invoice cancelled').trim(),
            actor.id, actor.full_name,
          ]
        );
        v.stock_qty = nextQty;
      }
    }

    if (sale.customer_id) {
      const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [sale.customer_id]);
      const cust = custRes.rows[0];
      if (cust) {
        const newBal = round2(Number(cust.outstanding_balance) - Number(sale.balance_due));
        const newSpent = round2(Math.max(0, Number(cust.total_spent) - Number(sale.grand_total)));
        await client.query(
          'UPDATE customers SET outstanding_balance = $2, total_spent = $3, total_visits = GREATEST(0, total_visits - 1), updated_at = NOW() WHERE id = $1',
          [cust.id, newBal, newSpent]
        );
        if (Number(sale.balance_due) > 0) {
          await client.query(
            `INSERT INTO customer_ledger
              (customer_id, entry_type, debit_amount, credit_amount, balance_after, reference_type, reference_id, reference_number, notes, created_by)
             VALUES ($1,'sale_cancel',0,$2,$3,'sale',$4,$5,'Cancelled unpaid/partial invoice',$6)`,
            [cust.id, sale.balance_due, newBal, sale.id, sale.invoice_number, actor.id]
          );
        }
      }
    }

    const updSale = await client.query(
      `UPDATE sales SET
         status = 'cancelled',
         payment_status = 'cancelled',
         balance_due = 0,
         cancel_reason = $2,
         cancelled_at = NOW(),
         cancelled_by = $3,
         approved_by = COALESCE($4, approved_by),
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [saleId, String(payload.reason || 'Cancelled').trim(), actor.id, payload._approvedBy || null]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      approvedBy: payload._approvedBy || null,
      action: 'SALE_CANCELLED',
      entityType: 'sale',
      entityId: saleId,
      summary: `Cancelled invoice ${sale.invoice_number}. Reason: ${payload.reason || 'N/A'}`,
    });

    return stripFinancialFields(updSale.rows[0], actor);
  });
}

async function createSaleReturn(saleId, payload = {}, actor) {
  if (!hasPermission(actor, 'pos', 'process_return')) {
    const ap = assertValidApproval(payload.approval_token, ['process_return', 'refund'], actor.id);
    if (!ap) {
      throw new ForbiddenError('Processing a return/credit note requires Manager or Owner approval.', 'MANAGER_APPROVAL_REQUIRED', {
        requiredAction: 'process_return',
      });
    }
    payload._approvedBy = ap.approved_by;
  }

  const reqLines = Array.isArray(payload.items) ? payload.items : [];
  if (!reqLines.length) throw new ValidationError('Select at least one sold item to return.');

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM credit_notes WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ...dup.rows[0], idempotentReplay: true };
    }

    const [shopRes, saleRes] = await Promise.all([
      client.query('SELECT * FROM shop_settings WHERE id = 1'),
      client.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [saleId]),
    ]);
    const shop = shopRes.rows[0];
    const sale = saleRes.rows[0];
    if (!sale) throw new NotFoundError('Original invoice not found.');
    if (sale.status === 'cancelled') throw new ConflictError('Cannot return items from a cancelled invoice.');

    const sItemsRes = await client.query('SELECT * FROM sale_items WHERE sale_id = $1 FOR UPDATE', [saleId]);
    const sItemMap = new Map(sItemsRes.rows.map((r) => [r.id, r]));

    let taxableTotal = 0, cgstTotal = 0, sgstTotal = 0, igstTotal = 0, taxTotal = 0, restockedCostReversal = 0;
    const prepared = [];

    for (const rl of reqLines) {
      const sItem = sItemMap.get(rl.sale_item_id) || [...sItemMap.values()].find((x) => x.variant_id === rl.variant_id);
      if (!sItem) throw new NotFoundError('Original invoice item not found.');
      const qty = round3(rl.quantity);
      const remaining = round3(Number(sItem.quantity) - Number(sItem.returned_qty));
      if (qty <= 0 || qty > remaining) {
        throw new ConflictError(`Return quantity (${qty}) exceeds returnable quantity (${remaining}) for "${sItem.product_name}".`, 'EXCEEDS_SOLD_QTY');
      }

      const ratio = qty / Number(sItem.quantity);
      const lineTaxable = round2(Number(sItem.taxable_amount) * ratio);
      const split = splitGstAmount(round2(Number(sItem.tax_amount) * ratio), sale.is_inter_state);
      const lineTot = round2(lineTaxable + split.total);
      const condition = rl.restock_condition === 'damaged' ? 'damaged' : 'good';
      const shouldRestock = condition === 'good' && rl.restock !== false;

      taxableTotal = round2(taxableTotal + lineTaxable);
      cgstTotal = round2(cgstTotal + split.cgst);
      sgstTotal = round2(sgstTotal + split.sgst);
      igstTotal = round2(igstTotal + split.igst);
      taxTotal = round2(taxTotal + split.total);
      if (shouldRestock) {
        restockedCostReversal = round2(restockedCostReversal + round2(Number(sItem.unit_cost_at_sale) * qty));
      }
      prepared.push({ sItem, qty, condition, shouldRestock, lineTaxable, split, lineTot });
    }

    const { total: totalAmount, roundOff } = roundSaleTotal(round2(taxableTotal + taxTotal), shop.round_off_enabled);
    const maxRefundable = round2(Number(sale.grand_total) - Number(sale.returned_total));
    if (totalAmount > maxRefundable + 0.5) {
      throw new ConflictError(
        `Refund amount (Rs.${totalAmount.toFixed(2)}) exceeds remaining refundable invoice value (Rs.${maxRefundable.toFixed(2)}).`,
        'REFUND_EXCEEDS_SALE'
      );
    }
    const cnDate = payload.credit_note_date ? new Date(payload.credit_note_date) : new Date();
    const cnNumber = await nextDocumentNumber(client, 'credit_note', shop.credit_note_prefix || 'CN', cnDate);

    const insCn = await client.query(
      `INSERT INTO credit_notes
        (credit_note_number, sale_id, original_invoice_number, customer_id, customer_name, customer_gstin,
         place_of_supply, is_inter_state, credit_note_date, taxable_amount, cgst_amount, sgst_amount,
         igst_amount, tax_amount, round_off, total_amount, restocked_cost_reversal, refund_method,
         refund_reference, reason, approved_by, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
       RETURNING *`,
      [
        cnNumber, sale.id, sale.invoice_number, sale.customer_id, sale.customer_name, sale.customer_gstin,
        sale.place_of_supply, sale.is_inter_state, cnDate, taxableTotal, cgstTotal, sgstTotal,
        igstTotal, taxTotal, roundOff, totalAmount, restockedCostReversal,
        payload.refund_method || 'cash', String(payload.refund_reference || '').trim(),
        String(payload.reason || 'Customer return').trim(), payload._approvedBy || null,
        payload.idempotency_key || null, actor.id,
      ]
    );
    const creditNote = insCn.rows[0];

    await commitReturnItemsAndBalances(client, { creditNote, sale, prepared, totalAmount, payload, actor });
    const itemsRes = await client.query('SELECT * FROM credit_note_items WHERE credit_note_id = $1', [creditNote.id]);
    return stripFinancialFields({ ...creditNote, items: itemsRes.rows }, actor);
  });
}


async function commitReturnItemsAndBalances(client, { creditNote, sale, prepared, totalAmount, payload, actor }) {
  for (const row of prepared) {
    await client.query(
      `INSERT INTO credit_note_items
        (credit_note_id, sale_item_id, variant_id, product_name, variant_name, hsn_code,
         quantity, restock_condition, restocked, unit_cost_at_sale, taxable_amount, gst_rate,
         cgst_amount, sgst_amount, igst_amount, tax_amount, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        creditNote.id, row.sItem.id, row.sItem.variant_id, row.sItem.product_name, row.sItem.variant_name,
        row.sItem.hsn_code, row.qty, row.condition, row.shouldRestock, row.sItem.unit_cost_at_sale, row.lineTaxable,
        row.sItem.gst_rate, row.split.cgst, row.split.sgst, row.split.igst, row.split.total, row.lineTot,
      ]
    );
    await client.query('UPDATE sale_items SET returned_qty = returned_qty + $2 WHERE id = $1', [row.sItem.id, row.qty]);

    const vRes = await client.query(
      `SELECT v.stock_qty, p.track_inventory FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1 FOR UPDATE OF v`,
      [row.sItem.variant_id]
    );
    const v = vRes.rows[0];
    if (v && v.track_inventory) {
      const prevQty = round3(v.stock_qty);
      const nextQty = row.shouldRestock ? round3(prevQty + row.qty) : prevQty;
      if (row.shouldRestock) {
        await client.query('UPDATE product_variants SET stock_qty = $2, updated_at = NOW() WHERE id = $1', [row.sItem.variant_id, nextQty]);
      }
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,'credit_note',$7,$8,$9,$10,$11)`,
        [
          row.sItem.variant_id, row.shouldRestock ? 'sale_return' : 'damage',
          row.shouldRestock ? row.qty : 0, prevQty, nextQty, row.sItem.unit_cost_at_sale,
          creditNote.id, creditNote.credit_note_number,
          !row.shouldRestock ? `Non-restocked return (${row.condition})` : 'Restocked customer return',
          actor.id, actor.full_name,
        ]
      );
    }
  }

  const allItemsRes = await client.query('SELECT quantity, returned_qty FROM sale_items WHERE sale_id = $1', [sale.id]);
  const fullyReturned = allItemsRes.rows.every((r) => Number(r.returned_qty) + 1e-6 >= Number(r.quantity));
  const newReturnedTotal = round2(Number(sale.returned_total) + totalAmount);
  const creditOffset = payload.refund_method === 'credit_adjustment' || Number(sale.balance_due) > 0
    ? Math.min(Number(sale.balance_due), totalAmount)
    : 0;
  const newSaleBalance = round2(Math.max(0, Number(sale.balance_due) - creditOffset));

  const nextSaleStatus = fullyReturned ? 'returned' : 'partial_return';
  const nextPayStatus = fullyReturned
    ? 'refunded'
    : newSaleBalance <= 0 && Number(sale.paid_amount) > 0
      ? 'paid'
      : sale.payment_status;

  await client.query(
    `UPDATE sales SET returned_total = $2, balance_due = $3, status = $4, payment_status = $5, updated_at = NOW()
     WHERE id = $1`,
    [sale.id, newReturnedTotal, newSaleBalance, nextSaleStatus, nextPayStatus]
  );

  if (sale.customer_id) {
    const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [sale.customer_id]);
    const cust = custRes.rows[0];
    if (cust) {
      const nextCustBal = round2(Number(cust.outstanding_balance) - creditOffset);
      const nextSpent = round2(Math.max(0, Number(cust.total_spent) - totalAmount));
      await client.query('UPDATE customers SET outstanding_balance=$2, total_spent=$3, updated_at=NOW() WHERE id=$1', [cust.id, nextCustBal, nextSpent]);
      if (creditOffset > 0) {
        await client.query(
          `INSERT INTO customer_ledger (customer_id, entry_type, debit_amount, credit_amount, balance_after, reference_type, reference_id, reference_number, notes, created_by)
           VALUES ($1,'credit_note',0,$2,$3,'credit_note',$4,$5,$6,$7)`,
          [cust.id, creditOffset, nextCustBal, creditNote.id, creditNote.credit_note_number, `Credit note against ${sale.invoice_number}`, actor.id]
        );
      }
    }
  }

  await writeAuditLog(client, {
    actorId: actor.id, actorName: actor.full_name, approvedBy: payload._approvedBy || null,
    action: 'CREDIT_NOTE_ISSUED', entityType: 'credit_note', entityId: creditNote.id,
    summary: `Issued credit note ${creditNote.credit_note_number} against ${sale.invoice_number} for Rs.${totalAmount.toFixed(2)}.`,
  });
}


async function listCreditNotes({ page = 1, limit = 50, search = '' } = {}, user) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const params = [];
  let where = '';
  if (search) {
    params.push(`%${String(search).trim()}%`);
    where = `WHERE (credit_note_number ILIKE $1 OR original_invoice_number ILIKE $1 OR customer_name ILIKE $1)`;
  }
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM credit_notes ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);
  const listParams = [...params, l, (p - 1) * l];
  const res = await db.query(
    `SELECT * FROM credit_notes ${where} ORDER BY credit_note_date DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return {
    items: stripFinancialFields(res.rows, user),
    meta: { page: p, limit: l, total, totalPages: Math.ceil(total / l) || 1 },
  };
}

async function getCreditNoteById(id, user) {
  const cnRes = await db.query('SELECT * FROM credit_notes WHERE id = $1', [id]);
  if (!cnRes.rows[0]) throw new NotFoundError('Credit note not found.');
  const itemsRes = await db.query('SELECT * FROM credit_note_items WHERE credit_note_id = $1', [id]);
  return stripFinancialFields({ ...cnRes.rows[0], items: itemsRes.rows }, user);
}

module.exports = {
  cancelSaleInvoice,
  createSaleReturn,
  listCreditNotes,
  getCreditNoteById,
};

