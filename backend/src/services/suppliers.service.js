'use strict';

const db = require('../db/postgres');
const { stripFinancialFields, canViewFinancials } = require('../config/permissions');
const { validateGstin, resolveStateCode, stateNameFromCode } = require('../domain/gst');
const { round2 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError } = require('../utils/errors');

function redactSupplierForRole(data, user) {
  if (!user || canViewFinancials(user)) return data;
  return stripFinancialFields(data, user);
}

async function getSuppliersSummary(user) {
  const res = await db.query(
    `SELECT
       COUNT(*)::int AS total_suppliers,
       COUNT(*) FILTER (WHERE status = 'active')::int AS active_suppliers,
       COUNT(*) FILTER (WHERE payable_balance > 0)::int AS suppliers_with_dues,
       COALESCE(SUM(GREATEST(payable_balance, 0)), 0)::numeric(14,2) AS total_payables,
       COALESCE(SUM(total_purchased), 0)::numeric(14,2) AS lifetime_purchases
     FROM suppliers`
  );
  const row = res.rows[0] || {};
  if (user && !canViewFinancials(user)) {
    return { total_suppliers: row.total_suppliers, active_suppliers: row.active_suppliers };
  }
  return row;
}

async function listSuppliers(filters = {}, user = null) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
  const conds = [];
  const params = [];

  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conds.push(`status = $${params.length}`);
  } else if (!filters.status) {
    conds.push(`status = 'active'`);
  }

  if (filters.balance_filter === 'due') {
    conds.push('payable_balance > 0');
  } else if (filters.balance_filter === 'clear') {
    conds.push('payable_balance <= 0');
  }

  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(name ILIKE $${idx} OR phone ILIKE $${idx} OR gstin ILIKE $${idx} OR contact_person ILIKE $${idx} OR COALESCE(email,'') ILIKE $${idx})`);
  }

  const sortMap = {
    name_asc: 'name ASC',
    name_desc: 'name DESC',
    payable_desc: 'payable_balance DESC, name ASC',
    purchased_desc: 'total_purchased DESC, name ASC',
    newest: 'created_at DESC',
  };
  const orderBy = sortMap[filters.sort] || 'name ASC';

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM suppliers ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT * FROM suppliers ${where} ORDER BY ${orderBy} LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const items = user && !canViewFinancials(user)
    ? res.rows.map(({ payable_balance, total_purchased, opening_balance, ...rest }) => rest)
    : res.rows;

  return {
    items: redactSupplierForRole(items, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function getSupplierDetails(id, user = null) {
  const supRes = await db.query('SELECT * FROM suppliers WHERE id = $1', [id]);
  if (!supRes.rows[0]) throw new NotFoundError('Supplier not found.');

  const [purchasesRes, ledgerRes, prodHistRes] = await Promise.all([
    db.query('SELECT * FROM purchases WHERE supplier_id = $1 ORDER BY purchase_date DESC LIMIT 50', [id]),
    db.query('SELECT * FROM supplier_ledger WHERE supplier_id = $1 ORDER BY created_at DESC LIMIT 100', [id]),
    db.query(
      `SELECT
         pi.variant_id,
         pi.product_name,
         pi.variant_name,
         pi.sku,
         COALESCE(SUM(pi.received_qty), 0)::numeric(12,3) AS total_received_qty,
         COALESCE(SUM(pi.quantity), 0)::numeric(12,3) AS total_ordered_qty,
         (ARRAY_AGG(pi.unit_cost ORDER BY p.purchase_date DESC))[1] AS last_unit_cost,
         MAX(p.purchase_date) AS last_purchased_at
       FROM purchase_items pi
       JOIN purchases p ON p.id = pi.purchase_id
       WHERE p.supplier_id = $1 AND p.status <> 'cancelled'
       GROUP BY pi.variant_id, pi.product_name, pi.variant_name, pi.sku
       ORDER BY MAX(p.purchase_date) DESC
       LIMIT 50`,
      [id]
    ),
  ]);

  const detail = {
    ...supRes.rows[0],
    purchases: purchasesRes.rows,
    ledger: ledgerRes.rows,
    supplied_products: prodHistRes.rows,
  };
  if (user && !canViewFinancials(user)) {
    const { payable_balance, total_purchased, opening_balance, ledger, ...safeRest } = detail;
    return stripFinancialFields({ ...safeRest, ledger: [] }, user);
  }
  return detail;
}

async function saveSupplier(id, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  if (!name) throw new ValidationError('Supplier name is required.');
  if (!phone || phone.length < 10) throw new ValidationError('Valid supplier phone number is required.');

  let stateName = String(payload.state || '').trim();
  let stateCode = resolveStateCode(payload.state_code || stateName);
  if (stateCode && !stateName) stateName = stateNameFromCode(stateCode);

  let cleanGstin = '';
  if (payload.gstin && String(payload.gstin).trim()) {
    const v = validateGstin(payload.gstin, stateName);
    cleanGstin = v.clean;
    stateCode = v.stateCode;
    stateName = v.stateName;
  }
  const gstType = cleanGstin ? (payload.gst_type === 'composition' ? 'composition' : 'regular') : 'unregistered';

  return db.withTransaction(async (client) => {
    if (!id) {
      const opening = round2(payload.opening_balance || 0);
      const ins = await client.query(
        `INSERT INTO suppliers
          (name, contact_person, phone, alt_phone, email, gstin, gst_type, address, city,
           state, state_code, pincode, payment_terms, opening_balance, payable_balance, notes, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,$15,$16,$17) RETURNING *`,
        [
          name, String(payload.contact_person || '').trim(), phone, String(payload.alt_phone || '').trim(),
          payload.email ? String(payload.email).trim().toLowerCase() : null, cleanGstin, gstType,
          String(payload.address || '').trim(), String(payload.city || '').trim(), stateName, stateCode,
          String(payload.pincode || '').trim(), payload.payment_terms || 'immediate', opening,
          String(payload.notes || '').trim(), payload.status || 'active', actor.id,
        ]
      );
      const supplier = ins.rows[0];
      if (opening !== 0) {
        await client.query(
          `INSERT INTO supplier_ledger
            (supplier_id, entry_type, credit_amount, debit_amount, balance_after, notes, created_by)
           VALUES ($1,'opening',$2,$3,$4,'Opening payable balance',$5)`,
          [supplier.id, opening > 0 ? opening : 0, opening < 0 ? Math.abs(opening) : 0, opening, actor.id]
        );
      }
      await writeAuditLog(client, {
        actorId: actor.id, actorName: actor.full_name, action: 'SUPPLIER_CREATED',
        entityType: 'supplier', entityId: supplier.id, summary: `Added supplier "${supplier.name}".`,
      });
      return supplier;
    }

    const upd = await client.query(
      `UPDATE suppliers SET
         name=$2, contact_person=$3, phone=$4, alt_phone=$5, email=$6, gstin=$7, gst_type=$8,
         address=$9, city=$10, state=$11, state_code=$12, pincode=$13, payment_terms=$14,
         notes=$15, status=$16, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        id, name, String(payload.contact_person || '').trim(), phone, String(payload.alt_phone || '').trim(),
        payload.email ? String(payload.email).trim().toLowerCase() : null, cleanGstin, gstType,
        String(payload.address || '').trim(), String(payload.city || '').trim(), stateName, stateCode,
        String(payload.pincode || '').trim(), payload.payment_terms || 'immediate',
        String(payload.notes || '').trim(), payload.status || 'active',
      ]
    );
    if (!upd.rows[0]) throw new NotFoundError('Supplier not found.');
    return upd.rows[0];
  });
}

async function setSupplierStatus(id, status, actor) {
  if (!['active', 'inactive'].includes(status)) {
    throw new ValidationError('Supplier status must be active or inactive.');
  }
  const upd = await db.query('UPDATE suppliers SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *', [id, status]);
  if (!upd.rows[0]) throw new NotFoundError('Supplier not found.');
  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: status === 'active' ? 'SUPPLIER_ACTIVATED' : 'SUPPLIER_DEACTIVATED',
    entityType: 'supplier',
    entityId: id,
    summary: `Marked supplier "${upd.rows[0].name}" as ${status}.`,
  });
  return upd.rows[0];
}

async function recordSupplierPayment(supplierId, payload = {}, actor) {
  const amount = round2(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.');
  }

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM supplier_ledger WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ledgerEntry: dup.rows[0], idempotentReplay: true };
    }
    const supRes = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [supplierId]);
    const supplier = supRes.rows[0];
    if (!supplier) throw new NotFoundError('Supplier not found.');

    const currentPayable = round2(supplier.payable_balance);
    if (!payload.allow_advance && amount > currentPayable) {
      throw new ValidationError(
        `Payment of ₹${amount.toFixed(2)} exceeds supplier outstanding balance of ₹${currentPayable.toFixed(2)}.`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    // Allocate FIFO across open unpaid/partial received purchase bills so bill statuses stay accurate
    let remainingToAllocate = amount;
    const openBills = await client.query(
      `SELECT id, paid_amount, balance_due
       FROM purchases
       WHERE supplier_id = $1 AND balance_due > 0 AND status IN ('received', 'partially_received', 'returned')
       ORDER BY purchase_date ASC, created_at ASC
       FOR UPDATE`,
      [supplierId]
    );

    const paidAt = payload.paid_at ? new Date(payload.paid_at) : new Date();
    for (const bill of openBills.rows) {
      if (remainingToAllocate <= 0) break;
      const alloc = round2(Math.min(remainingToAllocate, Number(bill.balance_due)));
      if (alloc <= 0) continue;
      const nextPaid = round2(Number(bill.paid_amount) + alloc);
      const nextDue = round2(Number(bill.balance_due) - alloc);
      const nextStatus = nextDue <= 0 ? 'paid' : 'partial';

      await client.query(
        'UPDATE purchases SET paid_amount = $2, balance_due = $3, payment_status = $4, updated_at = NOW() WHERE id = $1',
        [bill.id, nextPaid, nextDue, nextStatus]
      );
      await client.query(
        `INSERT INTO purchase_payments (purchase_id, amount, payment_method, reference, notes, paid_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          bill.id, alloc, payload.payment_method || 'cash',
          String(payload.reference || '').trim(), String(payload.notes || 'Supplier account payment').trim(),
          paidAt, actor.id,
        ]
      );
      remainingToAllocate = round2(remainingToAllocate - alloc);
    }

    const newBalance = round2(currentPayable - amount);
    await client.query('UPDATE suppliers SET payable_balance = $2, updated_at = NOW() WHERE id = $1', [supplierId, newBalance]);
    const ledRes = await client.query(
      `INSERT INTO supplier_ledger
        (supplier_id, entry_type, credit_amount, debit_amount, balance_after, payment_method, reference_number, idempotency_key, notes, created_by, created_at)
       VALUES ($1,'payment_made',0,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        supplierId, amount, newBalance, payload.payment_method || 'cash',
        String(payload.reference || '').trim(), payload.idempotency_key || null,
        String(payload.notes || '').trim(), actor.id, paidAt,
      ]
    );
    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: 'SUPPLIER_PAYMENT',
      entityType: 'supplier', entityId: supplierId, summary: `Paid ₹${amount.toFixed(2)} to "${supplier.name}".`,
    });
    return { ledgerEntry: ledRes.rows[0], payable_balance: newBalance };
  });
}

module.exports = {
  getSuppliersSummary,
  listSuppliers,
  getSupplierDetails,
  saveSupplier,
  setSupplierStatus,
  recordSupplierPayment,
};

