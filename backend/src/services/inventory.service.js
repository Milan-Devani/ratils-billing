'use strict';

const db = require('../db/postgres');
const { nextDocumentNumber } = require('../db/sequences');
const { stripFinancialFields } = require('../config/permissions');
const { round2, round3 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

async function getInventorySummary(user) {
  const [valRes, expiryRes] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS active_variants,
         COALESCE(SUM(GREATEST(v.stock_qty, 0)), 0)::numeric(14,3) AS total_units,
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.weighted_avg_cost), 0)::numeric(14,2) AS cost_valuation,
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.selling_price), 0)::numeric(14,2) AS retail_valuation,
         COUNT(*) FILTER (WHERE p.track_inventory = TRUE AND v.stock_qty <= 0)::int AS out_of_stock_count,
         COUNT(*) FILTER (WHERE p.track_inventory = TRUE AND v.stock_qty > 0 AND v.stock_qty <= v.low_stock_threshold)::int AS low_stock_count
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.status = 'active' AND p.status = 'active'`
    ),
    db.query(
      `SELECT COUNT(*)::int AS expiring_soon_count
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.status = 'active' AND p.status = 'active'
         AND v.expiry_date IS NOT NULL
         AND v.expiry_date <= (CURRENT_DATE + INTERVAL '30 days')`
    ),
  ]);

  const [lowAlerts, catValRes] = await Promise.all([
    db.query(
      `SELECT
         v.id AS variant_id, v.product_id, p.name AS product_name, v.variant_name,
         v.sku, v.barcode, v.stock_qty, v.low_stock_threshold, v.selling_price,
         v.weighted_avg_cost, v.expiry_date, p.unit_code, c.name AS category_name
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE v.status = 'active' AND p.status = 'active'
         AND p.track_inventory = TRUE
         AND (v.stock_qty <= v.low_stock_threshold OR (v.expiry_date IS NOT NULL AND v.expiry_date <= CURRENT_DATE + INTERVAL '30 days'))
       ORDER BY v.stock_qty ASC, v.expiry_date ASC NULLS LAST
       LIMIT 150`
    ),
    db.query(
      `SELECT
         COALESCE(c.name, 'Uncategorized') AS category_name,
         COUNT(v.id)::int AS sku_count,
         COALESCE(SUM(GREATEST(v.stock_qty, 0)), 0)::numeric(14,3) AS total_units,
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * (CASE WHEN v.weighted_avg_cost > 0 THEN v.weighted_avg_cost ELSE v.purchase_price END)), 0)::numeric(14,2) AS cost_valuation,
         COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.selling_price), 0)::numeric(14,2) AS retail_valuation
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE v.status = 'active' AND p.status = 'active'
       GROUP BY COALESCE(c.name, 'Uncategorized')
       ORDER BY retail_valuation DESC`
    ),
  ]);

  return stripFinancialFields(
    {
      ...valRes.rows[0],
      expiring_soon_count: expiryRes.rows[0]?.expiring_soon_count || 0,
      alerts: lowAlerts.rows,
      category_valuation: catValRes.rows,
    },
    user
  );
}

async function listCurrentStock(filters = {}, user) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 25));
  const conds = [`v.status = 'active'`, `p.status = 'active'`];
  const params = [];

  if (filters.category_id) {
    params.push(filters.category_id);
    conds.push(`p.category_id = $${params.length}`);
  }
  if (filters.stock_filter === 'low') {
    conds.push('p.track_inventory = TRUE AND v.stock_qty <= v.low_stock_threshold AND v.stock_qty > 0');
  } else if (filters.stock_filter === 'out') {
    conds.push('p.track_inventory = TRUE AND v.stock_qty <= 0');
  } else if (filters.stock_filter === 'alert') {
    conds.push('p.track_inventory = TRUE AND v.stock_qty <= v.low_stock_threshold');
  } else if (filters.stock_filter === 'healthy') {
    conds.push('v.stock_qty > v.low_stock_threshold');
  }

  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const i = params.length;
    conds.push(`(p.name ILIKE $${i} OR v.variant_name ILIKE $${i} OR v.sku ILIKE $${i} OR COALESCE(v.barcode,'') ILIKE $${i})`);
  }

  const sortMap = {
    stock_asc: 'v.stock_qty ASC, p.name ASC',
    stock_desc: 'v.stock_qty DESC, p.name ASC',
    name_asc: 'p.name ASC, v.variant_name ASC',
    value_desc: '(GREATEST(v.stock_qty, 0) * v.selling_price) DESC',
  };
  const orderBy = sortMap[filters.sort] || 'v.stock_qty ASC, p.name ASC';
  const where = `WHERE ${conds.join(' AND ')}`;

  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM product_variants v JOIN products p ON p.id = v.product_id ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT
       v.id AS variant_id, v.product_id, p.name AS product_name, v.variant_name, v.sku, v.barcode,
       p.unit_code, p.track_inventory, c.name AS category_name,
       v.stock_qty, v.low_stock_threshold, v.selling_price, v.mrp,
       v.purchase_price, v.weighted_avg_cost,
       (GREATEST(v.stock_qty, 0) * (CASE WHEN v.weighted_avg_cost > 0 THEN v.weighted_avg_cost ELSE v.purchase_price END))::numeric(14,2) AS cost_valuation,
       (GREATEST(v.stock_qty, 0) * v.selling_price)::numeric(14,2) AS retail_valuation
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     ${where}
     ORDER BY ${orderBy}
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: stripFinancialFields(res.rows, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function listStockAdjustments(filters = {}, user) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 25));
  const conds = [];
  const params = [];
  if (filters.adjustment_type) {
    params.push(filters.adjustment_type);
    conds.push(`sa.adjustment_type = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM stock_adjustments sa ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT sa.*, u.full_name AS created_by_name,
            (SELECT COUNT(*)::int FROM stock_adjustment_items sai WHERE sai.adjustment_id = sa.id) AS item_count
     FROM stock_adjustments sa
     LEFT JOIN users u ON u.id = sa.created_by
     ${where}
     ORDER BY sa.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return {
    items: stripFinancialFields(res.rows, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function listStockMovements(filters = {}, user) {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(filters.limit, 10) || 50));
  const conds = [];
  const params = [];

  if (filters.variant_id) {
    params.push(filters.variant_id);
    conds.push(`sm.variant_id = $${params.length}`);
  }
  if (filters.movement_type) {
    params.push(filters.movement_type);
    conds.push(`sm.movement_type = $${params.length}`);
  }
  if (filters.from) {
    params.push(new Date(filters.from));
    conds.push(`sm.created_at >= $${params.length}`);
  }
  if (filters.to) {
    params.push(new Date(filters.to));
    conds.push(`sm.created_at <= $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(p.name ILIKE $${idx} OR v.sku ILIKE $${idx} OR v.barcode ILIKE $${idx} OR sm.reference_number ILIKE $${idx})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM stock_movements sm
     JOIN product_variants v ON v.id = sm.variant_id JOIN products p ON p.id = v.product_id ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT sm.*, p.name AS product_name, v.variant_name, v.sku, v.barcode, p.unit_code
     FROM stock_movements sm
     JOIN product_variants v ON v.id = sm.variant_id
     JOIN products p ON p.id = v.product_id
     ${where}
     ORDER BY sm.created_at DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    items: stripFinancialFields(res.rows, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function createStockAdjustment(payload = {}, actor) {
  const adjType = payload.adjustment_type;
  const validTypes = ['damage', 'loss', 'expired', 'recount', 'return_restock', 'manual_add', 'manual_deduct'];
  if (!validTypes.includes(adjType)) {
    throw new ValidationError('Select a valid stock adjustment type.');
  }
  const cleanReason = String(payload.reason || '').trim();
  if (!cleanReason) {
    throw new ValidationError('Provide a reason for this stock adjustment.');
  }
  const lines = Array.isArray(payload.items) ? payload.items : [];
  if (!lines.length) throw new ValidationError('Provide at least one variant to adjust.');

  return db.withTransaction(async (client) => {
    if (payload.idempotency_key) {
      const dup = await client.query('SELECT * FROM stock_adjustments WHERE idempotency_key = $1', [payload.idempotency_key]);
      if (dup.rows[0]) return { ...dup.rows[0], idempotentReplay: true };
    }

    const shopRes = await client.query('SELECT allow_negative_stock_global FROM shop_settings WHERE id = 1');
    const globalAllowNeg = Boolean(shopRes.rows[0]?.allow_negative_stock_global);
    const adjNumber = await nextDocumentNumber(client, 'adjustment', 'ADJ');

    const sortedIds = [...new Set(lines.map((l) => l.variant_id))].sort();
    const lockRes = await client.query(
      `SELECT v.*, p.name AS product_name, p.allow_negative_stock
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[])
       ORDER BY v.id
       FOR UPDATE OF v`,
      [sortedIds]
    );
    const variantMap = new Map(lockRes.rows.map((r) => [r.id, r]));

    const insAdj = await client.query(
      `INSERT INTO stock_adjustments (adjustment_number, adjustment_type, reason, total_cost_impact, idempotency_key, created_by)
       VALUES ($1, $2, $3, 0, $4, $5) RETURNING *`,
      [adjNumber, adjType, cleanReason, payload.idempotency_key || null, actor.id]
    );
    const adjustment = insAdj.rows[0];
    let totalCostImpact = 0;
    let movedCount = 0;

    for (const line of lines) {
      const variant = variantMap.get(line.variant_id);
      if (!variant) throw new NotFoundError(`Variant ${line.variant_id} not found.`);

      const prevQty = round3(variant.stock_qty);
      let changeQty = 0;
      if (adjType === 'recount' && line.counted_qty !== undefined && line.counted_qty !== '') {
        const counted = Number(line.counted_qty);
        if (!Number.isFinite(counted) || counted < 0) {
          throw new ValidationError(`Counted quantity for ${variant.product_name} must be zero or greater.`);
        }
        changeQty = round3(counted - prevQty);
      } else {
        const rawNum = Number(line.quantity ?? line.quantity_change);
        if (!Number.isFinite(rawNum) || rawNum <= 0) {
          throw new ValidationError(`Enter a valid positive quantity for ${variant.product_name}.`);
        }
        changeQty = ['damage', 'loss', 'expired', 'manual_deduct'].includes(adjType) ? -round3(rawNum) : round3(rawNum);
      }
      if (changeQty === 0) continue;

      const newQty = round3(prevQty + changeQty);
      const allowNeg = Boolean(variant.allow_negative_stock || globalAllowNeg);
      if (newQty < 0 && !allowNeg) {
        throw new ConflictError(
          `Cannot deduct ${Math.abs(changeQty)} from "${variant.product_name} (${variant.variant_name})": only ${prevQty} in stock.`,
          'NEGATIVE_STOCK_BLOCKED'
        );
      }

      const unitCost = round2(variant.weighted_avg_cost || variant.purchase_price || 0);
      totalCostImpact = round2(totalCostImpact + Math.abs(changeQty) * unitCost);

      await client.query('UPDATE product_variants SET stock_qty = $2, updated_at = NOW() WHERE id = $1', [variant.id, newQty]);
      await client.query(
        `INSERT INTO stock_adjustment_items
          (adjustment_id, variant_id, previous_qty, quantity_change, new_qty, unit_cost, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [adjustment.id, variant.id, prevQty, changeQty, newQty, unitCost, String(line.notes || '').trim()]
      );

      const moveType = ['damage', 'loss', 'expired'].includes(adjType) ? adjType : 'adjustment';
      await client.query(
        `INSERT INTO stock_movements
          (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
           reference_type, reference_id, reference_number, notes, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,'stock_adjustment',$7,$8,$9,$10,$11)`,
        [
          variant.id, moveType, changeQty, prevQty, newQty, unitCost,
          adjustment.id, adjNumber, String(line.notes || cleanReason).trim(),
          actor.id, actor.full_name,
        ]
      );
      variant.stock_qty = newQty;
      movedCount += 1;
    }

    if (movedCount === 0) {
      throw new ValidationError('Counted quantities match current stock; no adjustment needed.');
    }

    const updatedAdj = await client.query(
      'UPDATE stock_adjustments SET total_cost_impact = $2 WHERE id = $1 RETURNING *',
      [adjustment.id, totalCostImpact]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'STOCK_ADJUSTED',
      entityType: 'stock_adjustment',
      entityId: adjustment.id,
      summary: `Recorded ${adjType} stock adjustment ${adjNumber} (${cleanReason}).`,
    });
    return stripFinancialFields(updatedAdj.rows[0], actor);
  });
}

module.exports = {
  getInventorySummary,
  listCurrentStock,
  listStockAdjustments,
  listStockMovements,
  createStockAdjustment,
};

