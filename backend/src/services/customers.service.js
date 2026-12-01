'use strict';

const db = require('../db/postgres');
const { validateGstin, resolveStateCode, stateNameFromCode } = require('../domain/gst');
const { round2 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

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

  if (filters.has_balance === 'true') {
    conds.push(`c.outstanding_balance > 0`);
  }

  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(c.name ILIKE $${idx} OR c.phone ILIKE $${idx} OR c.email ILIKE $${idx} OR c.gstin ILIKE $${idx})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM customers c ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT c.*, g.name AS group_name, g.discount_percent AS group_discount_percent
     FROM customers c
     LEFT JOIN customer_groups g ON g.id = c.group_id
     ${where}
     ORDER BY c.updated_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: res.rows,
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

  const [salesRes, ledgerRes] = await Promise.all([
    db.query(
      `SELECT id, invoice_number, sale_date, grand_total, paid_amount, balance_due, payment_status, status
       FROM sales WHERE customer_id = $1 ORDER BY sale_date DESC LIMIT 50`,
      [customerId]
    ),
    db.query(
      `SELECT * FROM customer_ledger WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [customerId]
    ),
  ]);

  return {
    ...custRes.rows[0],
    purchase_history: salesRes.rows,
    ledger: ledgerRes.rows,
  };
}

async function saveCustomer(id, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  const phone = String(payload.phone || '').trim();
  if (!name) throw new ValidationError('Customer name is required.');
  if (!phone || phone.length < 10) throw new ValidationError('Customer phone number must be at least 10 digits.');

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
      if (policy === 'phone_or_email_unique' && payload.email) {
        dupParams.push(String(payload.email).trim().toLowerCase());
        dupConds.push(`LOWER(email) = $${dupParams.length}`);
      }
      let sql = `SELECT id, name, phone FROM customers WHERE (${dupConds.join(' OR ')})`;
      if (id) {
        dupParams.push(id);
        sql += ` AND id <> $${dupParams.length}`;
      }
      const dupRes = await client.query(sql + ' LIMIT 1', dupParams);
      if (dupRes.rows[0]) {
        throw new ConflictError(
          `Customer "${dupRes.rows[0].name}" (${dupRes.rows[0].phone}) already exists with these contact details.`,
          'DUPLICATE_CUSTOMER'
        );
      }
    }

    const optIn = Boolean(payload.whatsapp_opt_in);
    const dob = payload.date_of_birth || null;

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
        payload.email !== undefined ? (payload.email ? String(payload.email).trim().toLowerCase() : null) : prev.email,
        payload.date_of_birth !== undefined ? payload.date_of_birth || null : prev.date_of_birth,
        payload.anniversary_date !== undefined ? payload.anniversary_date || null : prev.anniversary_date,
        String(payload.company_name ?? prev.company_name).trim(),
        cleanGstin,
        cleanGstin ? (payload.gst_type === 'composition' ? 'composition' : 'regular') : 'consumer',
        String(payload.address ?? prev.address).trim(),
        String(payload.city ?? prev.city).trim(),
        stateName || prev.state,
        stateCode || prev.state_code,
        String(payload.pincode ?? prev.pincode).trim(),
        payload.group_id !== undefined ? payload.group_id || null : prev.group_id,
        payload.credit_limit !== undefined ? round2(payload.credit_limit) : prev.credit_limit,
        nextOptIn,
        optInAt,
        String(payload.notes ?? prev.notes).trim(),
        payload.status || prev.status,
      ]
    );
    return upd.rows[0];
  });
}


async function recordCustomerPayment(customerId, payload = {}, actor) {
  const amount = round2(payload.amount);
  if (amount <= 0) throw new ValidationError('Payment amount must be greater than zero.');

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM customer_ledger WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ledgerEntry: dup.rows[0], idempotentReplay: true };
    }

    const custRes = await client.query('SELECT * FROM customers WHERE id = $1 FOR UPDATE', [customerId]);
    const customer = custRes.rows[0];
    if (!customer) throw new NotFoundError('Customer not found.');

    const newBalance = round2(Number(customer.outstanding_balance) - amount);
    await client.query('UPDATE customers SET outstanding_balance = $2, updated_at = NOW() WHERE id = $1', [
      customerId,
      newBalance,
    ]);

    const ledRes = await client.query(
      `INSERT INTO customer_ledger
        (customer_id, entry_type, debit_amount, credit_amount, balance_after, payment_method,
         reference_number, idempotency_key, notes, created_by)
       VALUES ($1,'payment_received',0,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        customerId,
        amount,
        newBalance,
        payload.payment_method || 'cash',
        String(payload.reference || '').trim(),
        payload.idempotency_key || null,
        String(payload.notes || '').trim(),
        actor.id,
      ]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMER_PAYMENT_RECEIVED',
      entityType: 'customer',
      entityId: customerId,
      summary: `Received Rs.${amount.toFixed(2)} from customer "${customer.name}".`,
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
  listCustomers,
  getCustomerDetails,
  saveCustomer,
  recordCustomerPayment,
  listBirthdays,
  listCustomerGroups,
};

