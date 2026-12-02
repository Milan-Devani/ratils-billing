'use strict';

const db = require('../db/postgres');
const { validateGstin, resolveStateCode, stateNameFromCode } = require('../domain/gst');
const { round2 } = require('../domain/tax-engine');
const { hasPermission } = require('../config/permissions');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, ForbiddenError, NotFoundError, ConflictError } = require('../utils/errors');

function normalizePhoneInput(raw) {
  return String(raw || '').replace(/[\s()-]/g, '').replace(/^\+91/, '').trim();
}

function validateOptionalEmail(email) {
  if (!email) return '';
  const clean = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return 'Enter a valid email address or leave email blank.';
  }
  return '';
}

function validateOptionalDob(dob) {
  if (!dob) return '';
  const s = String(dob).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'Date of birth must be in YYYY-MM-DD format.';
  const dt = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return 'Enter a valid calendar date for date of birth.';
  if (dt.getTime() > Date.now()) return 'Date of birth cannot be in the future.';
  return '';
}

async function getCustomersSummary() {
  const res = await db.query(
    `SELECT
       COUNT(*)::int AS total_customers,
       COUNT(*) FILTER (WHERE status = 'active')::int AS active_customers,
       COUNT(*) FILTER (WHERE outstanding_balance > 0)::int AS customers_with_dues,
       COALESCE(SUM(outstanding_balance) FILTER (WHERE outstanding_balance > 0), 0)::numeric(14,2) AS total_receivables,
       COALESCE(SUM(total_spent), 0)::numeric(14,2) AS lifetime_revenue
     FROM customers`
  );
  return res.rows[0];
}

async function listCustomers(filters = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
  const conds = [];
  const params = [];

  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conds.push(`c.status = $${params.length}`);
  } else if (!filters.status) {
    conds.push(`c.status = 'active'`);
  }

  if (filters.has_balance === 'true' || filters.balance_filter === 'due') {
    conds.push(`c.outstanding_balance > 0`);
  } else if (filters.balance_filter === 'clear') {
    conds.push(`c.outstanding_balance <= 0`);
  }

  if (filters.customer_type === 'business') {
    conds.push(`(c.gstin <> '' OR c.company_name <> '')`);
  } else if (filters.customer_type === 'retail') {
    conds.push(`(c.gstin = '' AND c.company_name = '')`);
  }

  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(c.name ILIKE $${idx} OR c.phone ILIKE $${idx} OR c.alt_phone ILIKE $${idx} OR c.email ILIKE $${idx} OR c.company_name ILIKE $${idx} OR c.gstin ILIKE $${idx})`);
  }

  const sortMap = {
    name_asc: 'LOWER(c.name) ASC',
    name_desc: 'LOWER(c.name) DESC',
    spent_desc: 'c.total_spent DESC, LOWER(c.name) ASC',
    balance_desc: 'c.outstanding_balance DESC, LOWER(c.name) ASC',
    recent_purchase: 'c.last_purchase_at DESC NULLS LAST, c.updated_at DESC',
    newest: 'c.created_at DESC',
    oldest: 'c.created_at ASC',
  };
  const orderBy = sortMap[filters.sort] || 'c.updated_at DESC';

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM customers c ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT c.*, g.name AS group_name, g.discount_percent AS group_discount_percent
     FROM customers c
     LEFT JOIN customer_groups g ON g.id = c.group_id
     ${where}
     ORDER BY ${orderBy}
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: res.rows,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function getCustomerPurchaseHistory(customerId, filters = {}) {
  const custCheck = await db.query('SELECT id FROM customers WHERE id = $1', [customerId]);
  if (!custCheck.rows[0]) throw new NotFoundError('Customer not found.');

  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 25));
  const conds = ['s.customer_id = $1'];
  const params = [customerId];

  if (filters.payment_status) {
    params.push(filters.payment_status);
    conds.push(`s.payment_status = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    conds.push(`s.status = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    conds.push(`s.invoice_number ILIKE $${params.length}`);
  }

  const where = `WHERE ${conds.join(' AND ')}`;
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM sales s ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const salesRes = await db.query(
    `SELECT
       s.id, s.invoice_number, s.sale_date, s.customer_name AS snapshot_customer_name,
       s.customer_phone AS snapshot_customer_phone, s.customer_gstin AS snapshot_customer_gstin,
       s.grand_total, s.paid_amount, s.balance_due, s.returned_total,
       s.payment_status, s.primary_payment_method, s.status,
       COALESCE(it.items_count, 0)::int AS items_count,
       COALESCE(it.items_summary, '') AS items_summary,
       COALESCE(it.items, '[]'::jsonb) AS items,
       COALESCE(cn.credit_notes_count, 0)::int AS credit_notes_count
     FROM sales s
     LEFT JOIN LATERAL (
       SELECT
         COUNT(*)::int AS items_count,
         STRING_AGG(
           CASE WHEN si.variant_name <> '' AND si.variant_name <> 'Default'
             THEN si.product_name || ' (' || si.variant_name || ') x' || TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM si.quantity::text))
             ELSE si.product_name || ' x' || TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM si.quantity::text))
           END,
           ', ' ORDER BY si.product_name ASC
         ) AS items_summary,
         JSONB_AGG(
           JSONB_BUILD_OBJECT(
             'id', si.id,
             'product_name', si.product_name,
             'variant_name', si.variant_name,
             'quantity', si.quantity,
             'returned_qty', si.returned_qty,
             'unit_price', si.unit_price,
             'line_total', si.line_total
           ) ORDER BY si.product_name ASC
         ) AS items
       FROM sale_items si WHERE si.sale_id = s.id
     ) it ON TRUE
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS credit_notes_count FROM credit_notes c WHERE c.sale_id = s.id
     ) cn ON TRUE
     ${where}
     ORDER BY s.sale_date DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: salesRes.rows,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function getCustomerDetails(customerId) {
  const custRes = await db.query(
    `SELECT c.*, g.name AS group_name, g.discount_percent AS group_discount_percent
     FROM customers c
     LEFT JOIN customer_groups g ON g.id = c.group_id
     WHERE c.id = $1`,
    [customerId]
  );
  if (!custRes.rows[0]) throw new NotFoundError('Customer not found.');

  const [historyOut, ledgerRes] = await Promise.all([
    getCustomerPurchaseHistory(customerId, { page: 1, limit: 50 }),
    db.query(
      `SELECT * FROM customer_ledger WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [customerId]
    ),
  ]);

  return {
    ...custRes.rows[0],
    purchase_history: historyOut.items,
    purchase_history_meta: historyOut.meta,
    ledger: ledgerRes.rows,
  };
}

async function saveCustomer(id, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  const phone = normalizePhoneInput(payload.phone);
  if (!name) throw new ValidationError('Customer name is required.');
  if (!phone || !/^\d{10,15}$/.test(phone)) {
    throw new ValidationError('Customer phone number must contain 10 to 15 digits.');
  }

  const emailRaw = payload.email !== undefined && payload.email !== null ? String(payload.email).trim().toLowerCase() : '';
  if (emailRaw) {
    const emailErr = validateOptionalEmail(emailRaw);
    if (emailErr) throw new ValidationError(emailErr);
  }

  const dobRaw = payload.date_of_birth !== undefined && payload.date_of_birth !== null ? String(payload.date_of_birth).trim() : '';
  if (dobRaw) {
    const dobErr = validateOptionalDob(dobRaw);
    if (dobErr) throw new ValidationError(dobErr);
  }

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

  return db.withTransaction(async (client) => {
    const shopRes = await client.query('SELECT duplicate_customer_policy FROM shop_settings WHERE id = 1');
    const policy = shopRes.rows[0]?.duplicate_customer_policy || 'phone_unique';

    if (policy !== 'allow') {
      const dupConds = ['phone = $1'];
      const dupParams = [phone];
      if (policy === 'phone_or_email_unique' && emailRaw) {
        dupParams.push(emailRaw);
        dupConds.push(`LOWER(email) = $${dupParams.length}`);
      }
      if (cleanGstin) {
        dupParams.push(cleanGstin);
        dupConds.push(`gstin = $${dupParams.length}`);
      }
      let sql = `SELECT id, name FROM customers WHERE (${dupConds.join(' OR ')})`;
      if (id) {
        dupParams.push(id);
        sql += ` AND id <> $${dupParams.length}`;
      }
      const dupRes = await client.query(sql + ' LIMIT 1', dupParams);
      if (dupRes.rows[0]) {
        throw new ConflictError(
          `A customer record ("${dupRes.rows[0].name}") already exists with this phone, email, or GSTIN.`,
          'DUPLICATE_CUSTOMER',
          { existingCustomerId: dupRes.rows[0].id }
        );
      }
    }

    const optIn = Boolean(payload.whatsapp_opt_in);
    const dob = dobRaw || null;

    if (!id) {
      const opening = round2(payload.opening_balance || 0);
      const ins = await client.query(
        `INSERT INTO customers
          (name, phone, alt_phone, email, date_of_birth, anniversary_date, gender,
           company_name, gstin, gst_type, address, city, state, state_code, pincode,
           group_id, credit_limit, opening_balance, outstanding_balance,
           whatsapp_opt_in, whatsapp_opt_in_at, notes, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18,$19,$20,$21,$22,$23)
         RETURNING *`,
        [
          name, phone, String(payload.alt_phone || '').trim(),
          payload.email ? String(payload.email).trim().toLowerCase() : null,
          dob, payload.anniversary_date || null, String(payload.gender || '').trim(),
          String(payload.company_name || '').trim(), cleanGstin,
          cleanGstin ? (payload.gst_type === 'composition' ? 'composition' : 'regular') : 'consumer',
          String(payload.address || '').trim(), String(payload.city || '').trim(),
          stateName, stateCode, String(payload.pincode || '').trim(),
          payload.group_id || null, round2(payload.credit_limit || 0), opening,
          optIn, optIn ? new Date() : null, String(payload.notes || '').trim(),
          payload.status || 'active', actor.id,
        ]
      );
      const customer = ins.rows[0];
      if (opening !== 0) {
        await client.query(
          `INSERT INTO customer_ledger (customer_id, entry_type, debit_amount, credit_amount, balance_after, notes, created_by)
           VALUES ($1,'opening',$2,$3,$4,'Opening receivable balance',$5)`,
          [customer.id, opening > 0 ? opening : 0, opening < 0 ? Math.abs(opening) : 0, opening, actor.id]
        );
      }
      await writeAuditLog(client, {
        actorId: actor.id,
        actorName: actor.full_name,
        action: 'CUSTOMER_CREATED',
        entityType: 'customer',
        entityId: customer.id,
        summary: `Created customer account "${customer.name}".`,
      });
      return customer;
    }

    const prevRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [id]);
    const prev = prevRes.rows[0];
    if (!prev) throw new NotFoundError('Customer not found.');

    const nextOptIn = payload.whatsapp_opt_in !== undefined ? Boolean(payload.whatsapp_opt_in) : prev.whatsapp_opt_in;
    const optInAt = nextOptIn && !prev.whatsapp_opt_in ? new Date() : (nextOptIn ? prev.whatsapp_opt_in_at : null);

    const upd = await client.query(
      `UPDATE customers SET
         name=$2, phone=$3, alt_phone=$4, email=$5, date_of_birth=$6, anniversary_date=$7,
         company_name=$8, gstin=$9, gst_type=$10, address=$11, city=$12, state=$13, state_code=$14,
         pincode=$15, group_id=$16, credit_limit=$17, whatsapp_opt_in=$18, whatsapp_opt_in_at=$19,
         notes=$20, status=$21, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        id, name, phone, String(payload.alt_phone ?? prev.alt_phone).trim(),
        payload.email !== undefined ? (emailRaw || null) : prev.email,
        payload.date_of_birth !== undefined ? (dobRaw || null) : prev.date_of_birth,
        payload.anniversary_date !== undefined ? payload.anniversary_date || null : prev.anniversary_date,
        String(payload.company_name ?? prev.company_name).trim(),
        payload.gstin !== undefined ? cleanGstin : prev.gstin,
        (payload.gstin !== undefined ? cleanGstin : prev.gstin)
          ? (payload.gst_type === 'composition' ? 'composition' : 'regular')
          : 'consumer',
        String(payload.address ?? prev.address).trim(),
        String(payload.city ?? prev.city).trim(),
        payload.state !== undefined ? stateName : prev.state,
        payload.state !== undefined || payload.gstin !== undefined ? stateCode : prev.state_code,
        String(payload.pincode ?? prev.pincode).trim(),
        payload.group_id !== undefined ? payload.group_id || null : prev.group_id,
        payload.credit_limit !== undefined ? round2(payload.credit_limit) : prev.credit_limit,
        nextOptIn,
        optInAt,
        String(payload.notes ?? prev.notes).trim(),
        payload.status || prev.status,
      ]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customer',
      entityId: id,
      summary: `Updated customer profile "${upd.rows[0].name}".`,
    });
    return upd.rows[0];
  });
}

async function setCustomerStatus(customerId, nextStatus, actor) {
  const status = String(nextStatus || '').trim().toLowerCase();
  if (!['active', 'inactive', 'blocked'].includes(status)) {
    throw new ValidationError('Customer status must be active, inactive, or blocked.');
  }
  return db.withTransaction(async (client) => {
    const upd = await client.query(
      'UPDATE customers SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
      [customerId, status]
    );
    if (!upd.rows[0]) throw new NotFoundError('Customer not found.');
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMER_STATUS_CHANGED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Changed customer "${upd.rows[0].name}" status to ${status}.`,
    });
    return upd.rows[0];
  });
}


async function recordCustomerPayment(customerId, payload = {}, actor) {
  const amount = round2(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Payment amount must be greater than zero.');
  }
  const method = String(payload.payment_method || 'cash').toLowerCase();

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM customer_ledger WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ledgerEntry: dup.rows[0], idempotentReplay: true };
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const customer = custRes.rows[0];
    if (!customer) throw new NotFoundError('Customer not found.');

    const currentBal = round2(customer.outstanding_balance);
    if (currentBal <= 0 && !payload.allow_advance) {
      throw new ConflictError('Customer has no outstanding balance due.', 'NO_OUTSTANDING_BALANCE');
    }
    if (!payload.allow_advance && amount > currentBal + 0.009) {
      throw new ValidationError(
        `Payment amount (Rs.${amount.toFixed(2)}) exceeds customer outstanding balance (Rs.${currentBal.toFixed(2)}).`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const newBalance = round2(currentBal - amount);
    await client.query('UPDATE customers SET outstanding_balance = $2, updated_at = NOW() WHERE id = $1', [
      customerId,
      newBalance,
    ]);

    if (payload.allocate_invoices !== false) {
      const openSales = await client.query(
        `SELECT id, paid_amount, balance_due
         FROM sales
         WHERE customer_id = $1 AND status <> 'cancelled' AND balance_due > 0
         ORDER BY sale_date ASC
         FOR UPDATE`,
        [customerId]
      );
      let rem = amount;
      for (const s of openSales.rows) {
        if (rem <= 0) break;
        const apply = round2(Math.min(Number(s.balance_due), rem));
        if (apply <= 0) continue;
        const nextPaid = round2(Number(s.paid_amount) + apply);
        const nextDue = round2(Number(s.balance_due) - apply);
        await client.query(
          `INSERT INTO sale_payments (sale_id, payment_method, amount, reference, notes, created_by)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [s.id, method, apply, String(payload.reference || '').trim(), 'Customer account settlement', actor.id]
        );
        await client.query(
          'UPDATE sales SET paid_amount = $2, balance_due = $3, payment_status = $4, updated_at = NOW() WHERE id = $1',
          [s.id, nextPaid, nextDue, nextDue <= 0 ? 'paid' : 'partial']
        );
        rem = round2(rem - apply);
      }
    }

    const ledRes = await client.query(
      `INSERT INTO customer_ledger
        (customer_id, entry_type, debit_amount, credit_amount, balance_after, payment_method,
         reference_number, idempotency_key, notes, created_by)
       VALUES ($1,'payment_received',0,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        customerId, amount, newBalance, method,
        String(payload.reference || '').trim(),
        payload.idempotency_key || null,
        String(payload.notes || 'Account payment received').trim(),
        actor.id,
      ]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMER_PAYMENT_RECEIVED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Received Rs.${amount.toFixed(2)} (${method}) on customer account "${customer.name}".`,
    });

    return { ledgerEntry: ledRes.rows[0], outstanding_balance: newBalance };
  });
}

async function recordCustomerBalanceAdjustment(customerId, payload = {}, actor) {
  if (!hasPermission(actor, 'financials', 'read') && !hasPermission(actor, 'pos', 'approve_restricted')) {
    throw new ForbiddenError('Only Manager or Owner can post manual customer balance adjustments.', 'FORBIDDEN');
  }
  const adjType = payload.adjustment_type === 'credit' ? 'credit' : payload.adjustment_type === 'debit' ? 'debit' : '';
  if (!adjType) throw new ValidationError('Specify adjustment_type as "debit" (increase due) or "credit" (reduce due).');

  const amount = round2(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ValidationError('Adjustment amount must be greater than zero.');
  }
  const reason = String(payload.reason || payload.notes || '').trim();
  if (!reason) throw new ValidationError('Provide an audit reason for the balance adjustment.');

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM customer_ledger WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ledgerEntry: dup.rows[0], idempotentReplay: true };
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const customer = custRes.rows[0];
    if (!customer) throw new NotFoundError('Customer not found.');

    const delta = adjType === 'debit' ? amount : -amount;
    const newBalance = round2(Number(customer.outstanding_balance) + delta);

    await client.query('UPDATE customers SET outstanding_balance = $2, updated_at = NOW() WHERE id = $1', [
      customerId,
      newBalance,
    ]);

    const ledRes = await client.query(
      `INSERT INTO customer_ledger
        (customer_id, entry_type, debit_amount, credit_amount, balance_after,
         reference_type, reference_number, idempotency_key, notes, created_by)
       VALUES ($1,'adjustment',$2,$3,$4,'adjustment',$5,$6,$7,$8) RETURNING *`,
      [
        customerId,
        adjType === 'debit' ? amount : 0,
        adjType === 'credit' ? amount : 0,
        newBalance,
        String(payload.reference || '').trim(),
        payload.idempotency_key || null,
        reason,
        actor.id,
      ]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMER_BALANCE_ADJUSTED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Adjusted customer "${customer.name}" balance (${adjType} Rs.${amount.toFixed(2)}). Reason: ${reason}`,
      beforeState: { outstanding_balance: Number(customer.outstanding_balance) },
      afterState: { outstanding_balance: newBalance },
    });

    return { ledgerEntry: ledRes.rows[0], outstanding_balance: newBalance };
  });
}

async function listBirthdays({ daysAhead = 7, referenceDate = new Date() } = {}) {
  const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const istMs = ref.getTime() + 330 * 60 * 1000;
  const baseDate = new Date(istMs);
  const year = baseDate.getUTCFullYear();

  const targetMonthDays = [];
  for (let d = 0; d <= Math.min(Math.max(0, Number(daysAhead) || 0), 31); d += 1) {
    const dt = new Date(Date.UTC(year, baseDate.getUTCMonth(), baseDate.getUTCDate() + d));
    targetMonthDays.push(`${dt.getUTCMonth() + 1}-${dt.getUTCDate()}`);
    // Handle Feb 29 birthdays on Feb 28 in non-leap years
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (!isLeap && dt.getUTCMonth() === 1 && dt.getUTCDate() === 28) {
      targetMonthDays.push('2-29');
    }
  }

  const res = await db.query(
    `SELECT
       c.id, c.name, c.phone, c.date_of_birth, c.whatsapp_opt_in, c.total_spent,
       EXISTS (
         SELECT 1 FROM birthday_greetings_log bgl
         WHERE bgl.customer_id = c.id AND bgl.greeting_year = $2
       ) AS greeted_this_year
     FROM customers c
     WHERE c.status = 'active'
       AND c.date_of_birth IS NOT NULL
       AND (EXTRACT(MONTH FROM c.date_of_birth)::int || '-' || EXTRACT(DAY FROM c.date_of_birth)::int) = ANY($1::text[])
     ORDER BY EXTRACT(MONTH FROM c.date_of_birth), EXTRACT(DAY FROM c.date_of_birth), c.name ASC`,
    [targetMonthDays, year]
  );

  return res.rows;
}

async function listCustomerGroups() {
  const res = await db.query('SELECT * FROM customer_groups ORDER BY discount_percent ASC, name ASC');
  return res.rows;
}

module.exports = {
  normalizePhoneInput,
  validateOptionalEmail,
  validateOptionalDob,
  getCustomersSummary,
  listCustomers,
  getCustomerPurchaseHistory,
  getCustomerDetails,
  saveCustomer,
  setCustomerStatus,
  recordCustomerPayment,
  recordCustomerBalanceAdjustment,
  listBirthdays,
  listCustomerGroups,
};

