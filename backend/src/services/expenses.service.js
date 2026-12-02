'use strict';

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { round2 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError } = require('../utils/errors');

async function listExpenseCategories() {
  const res = await db.query('SELECT * FROM expense_categories WHERE is_active = TRUE ORDER BY name ASC');
  return res.rows;
}

async function saveExpenseCategory(payload = {}) {
  const name = String(payload.name || '').trim();
  if (!name) throw new ValidationError('Expense category name is required.');
  const res = await db.query(
    `INSERT INTO expense_categories (name, description, is_active)
     VALUES ($1, $2, TRUE)
     ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description, is_active = TRUE
     RETURNING *`,
    [name, String(payload.description || '').trim()]
  );
  return res.rows[0];
}

async function getExpensesSummary() {
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const todayStr = istNow.toISOString().slice(0, 10);
  const monthStartStr = `${todayStr.slice(0, 7)}-01`;

  const [kpiRes, catRes] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS total_vouchers,
         COALESCE(SUM(amount) FILTER (WHERE expense_date = $1::date), 0)::numeric(14,2) AS today_total,
         COALESCE(SUM(amount) FILTER (WHERE expense_date >= $2::date), 0)::numeric(14,2) AS this_month_total,
         COALESCE(SUM(amount), 0)::numeric(14,2) AS all_time_total
       FROM expenses`,
      [todayStr, monthStartStr]
    ),
    db.query(
      `SELECT category_name, COUNT(*)::int AS count, COALESCE(SUM(amount), 0)::numeric(14,2) AS total_amount
       FROM expenses
       WHERE expense_date >= $1::date
       GROUP BY category_name
       ORDER BY total_amount DESC`,
      [monthStartStr]
    ),
  ]);

  return {
    ...kpiRes.rows[0],
    by_category: catRes.rows,
  };
}

async function listExpenses(filters = {}) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
  const conds = [];
  const params = [];

  if (filters.category_id) {
    params.push(filters.category_id);
    conds.push(`category_id = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conds.push(`expense_date >= $${params.length}::date`);
  }
  if (filters.to) {
    params.push(filters.to);
    conds.push(`expense_date <= $${params.length}::date`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(title ILIKE $${idx} OR category_name ILIKE $${idx} OR recipient_name ILIKE $${idx} OR expense_number ILIKE $${idx})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const [countRes, sumRes] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS total FROM expenses ${where}`, params),
    db.query(`SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_amount FROM expenses ${where}`, params),
  ]);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT * FROM expenses ${where} ORDER BY expense_date DESC, created_at DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: res.rows,
    totalAmount: Number(sumRes.rows[0]?.total_amount || 0),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function saveExpense(id, payload = {}, actor) {
  const title = String(payload.title || '').trim();
  const amount = round2(payload.amount);
  if (!title) throw new ValidationError('Expense title is required.');
  if (amount <= 0) throw new ValidationError('Expense amount must be greater than zero.');

  let categoryId = payload.category_id || null;
  let categoryName = String(payload.category_name || '').trim();
  if (categoryId) {
    const catRes = await db.query('SELECT name FROM expense_categories WHERE id = $1', [categoryId]);
    if (catRes.rows[0]) categoryName = catRes.rows[0].name;
  }
  if (!categoryName) categoryName = 'Miscellaneous';

  return db.withTransaction(async (client) => {
    if (!id) {
      const expNumber = await nextDocumentNumber(client, 'expense', 'EXP');
      const ins = await client.query(
        `INSERT INTO expenses
          (expense_number, category_id, category_name, title, amount, payment_method,
           recipient_name, reference_number, expense_date, attachment_url, notes, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [
          expNumber, categoryId, categoryName, title, amount, payload.payment_method || 'cash',
          String(payload.recipient_name || '').trim(), String(payload.reference_number || '').trim(),
          payload.expense_date || new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
          String(payload.attachment_url || '').trim(), String(payload.notes || '').trim(),
          actor.id, actor.full_name,
        ]
      );
      await writeAuditLog(client, {
        actorId: actor.id, actorName: actor.full_name, action: 'EXPENSE_CREATED',
        entityType: 'expense', entityId: ins.rows[0].id,
        summary: `Recorded expense ${expNumber} (${title}) of Rs.${amount.toFixed(2)}.`,
      });
      return ins.rows[0];
    }

    const upd = await client.query(
      `UPDATE expenses SET
         category_id=$2, category_name=$3, title=$4, amount=$5, payment_method=$6,
         recipient_name=$7, reference_number=$8, expense_date=$9,
         attachment_url=COALESCE(NULLIF($10,''), attachment_url), notes=$11, updated_at=NOW()
       WHERE id=$1 RETURNING *`,
      [
        id, categoryId, categoryName, title, amount, payload.payment_method || 'cash',
        String(payload.recipient_name || '').trim(), String(payload.reference_number || '').trim(),
        payload.expense_date || new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
        String(payload.attachment_url || '').trim(), String(payload.notes || '').trim(),
      ]
    );
    if (!upd.rows[0]) throw new NotFoundError('Expense not found.');
    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: 'EXPENSE_UPDATED',
      entityType: 'expense', entityId: id,
      summary: `Updated expense ${upd.rows[0].expense_number} (${title}) to Rs.${amount.toFixed(2)}.`,
    });
    return upd.rows[0];
  });
}

async function deleteExpense(id, actor) {
  const del = await db.query('DELETE FROM expenses WHERE id = $1 RETURNING *', [id]);
  if (!del.rows[0]) throw new NotFoundError('Expense not found.');
  await writeAuditLog(db, {
    actorId: actor.id, actorName: actor.full_name, action: 'EXPENSE_DELETED',
    entityType: 'expense', entityId: id, summary: `Deleted expense ${del.rows[0].expense_number}.`,
  });
  return { deleted: true };
}

module.exports = {
  listExpenseCategories,
  saveExpenseCategory,
  getExpensesSummary,
  listExpenses,
  saveExpense,
  deleteExpense,
};
