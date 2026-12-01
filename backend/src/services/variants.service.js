'use strict';

const db = require('../db/postgres');
const { stripFinancialFields } = require('../config/permissions');
const { normalizeBarcode, toGtin14 } = require('../domain/barcodes');
const { round2, round3 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

function cleanToken(str, len = 3) {
  return String(str || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, len);
}

async function generateUniqueSkus({ name = '', brand = '', category_name = '', attributes_list = [], count = 1 } = {}) {
  const items = Array.isArray(attributes_list) && attributes_list.length
    ? attributes_list
    : Array.from({ length: Math.min(Math.max(1, parseInt(count, 10) || 1), 100) }, () => ({}));

  const pTok = cleanToken(name, 4) || cleanToken(category_name, 3) || 'ITEM';
  const bTok = cleanToken(brand, 3);

  return db.withTransaction(async (client) => {
    const skus = [];
    for (const attrs of items) {
      const attrToks = Object.values(attrs || {})
        .map((v) => cleanToken(v, 3))
        .filter(Boolean)
        .slice(0, 2);
      let candidate = '';
      for (let attempt = 0; attempt < 25 && !candidate; attempt += 1) {
        const sRes = await client.query(
          `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding)
           VALUES ('sku:auto', 'SKU', 'GLOBAL', 1, 4)
           ON CONFLICT (sequence_key) DO UPDATE SET last_value = invoice_sequences.last_value + 1
           RETURNING last_value`
        );
        const seqPart = String(sRes.rows[0].last_value).padStart(4, '0');
        const trySku = [bTok, pTok, ...attrToks, seqPart].filter(Boolean).join('-').slice(0, 48);
        const clash = await client.query('SELECT 1 FROM product_variants WHERE UPPER(sku) = UPPER($1) LIMIT 1', [trySku]);
        if (!clash.rows[0]) candidate = trySku;
      }
      if (!candidate) throw new ValidationError('Could not generate unique SKU.');
      skus.push(candidate);
    }
    return { skus, sku: skus[0] };
  });
}

async function listVariants(queryOpts = {}, user) {
  const page = Math.max(1, parseInt(queryOpts.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(queryOpts.limit, 10) || 30));
  const conds = [`v.status <> 'archived'`, `p.status <> 'archived'`];
  const params = [];

  if (queryOpts.product_id) {
    params.push(queryOpts.product_id);
    conds.push(`v.product_id = $${params.length}`);
  }
  if (queryOpts.category_id) {
    params.push(queryOpts.category_id);
    conds.push(`p.category_id = $${params.length}`);
  }
  if (queryOpts.status && queryOpts.status !== 'all') {
    params.push(queryOpts.status);
    conds.push(`v.status = $${params.length}`);
  }
  if (queryOpts.missing_barcode === 'true') {
    conds.push(`(v.barcode IS NULL OR v.barcode = '')`);
  } else if (queryOpts.missing_barcode === 'false') {
    conds.push(`(v.barcode IS NOT NULL AND v.barcode <> '')`);
  }
  if (queryOpts.stock_filter === 'low') {
    conds.push('v.stock_qty <= v.low_stock_threshold AND v.stock_qty > 0');
  } else if (queryOpts.stock_filter === 'out') {
    conds.push('v.stock_qty <= 0');
  }
  if (queryOpts.search) {
    params.push(`%${String(queryOpts.search).trim()}%`);
    const i = params.length;
    conds.push(`(p.name ILIKE $${i} OR v.variant_name ILIKE $${i} OR v.sku ILIKE $${i} OR COALESCE(v.barcode,'') ILIKE $${i})`);
  }

  const where = `WHERE ${conds.join(' AND ')}`;
  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM product_variants v JOIN products p ON p.id = v.product_id ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.total || 0);

  const pagedParams = [...params, limit, (page - 1) * limit];
  const rowsRes = await db.query(
    `SELECT
       v.*,
       p.name AS product_name,
       p.brand,
       p.product_type,
       p.unit_code,
       p.gst_rate AS product_gst_rate,
       COALESCE(v.gst_rate_override, p.gst_rate) AS effective_gst_rate,
       p.image_url,
       c.name AS category_name
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     ${where}
     ORDER BY p.name ASC, v.is_default DESC, v.variant_name ASC
     LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`,
    pagedParams
  );

  return {
    items: stripFinancialFields(rowsRes.rows, user),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

function assertValidPrices({ purchase_price, selling_price, mrp, low_stock_threshold, gst_rate_override }) {
  const checks = [
    ['purchase_price', purchase_price],
    ['selling_price', selling_price],
    ['mrp', mrp],
    ['low_stock_threshold', low_stock_threshold],
  ];
  for (const [field, val] of checks) {
    if (val !== undefined && val !== null && val !== '') {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) {
        throw new ValidationError(`${field.replace(/_/g, ' ')} must be zero or greater.`, 'INVALID_PRICE');
      }
    }
  }
  if (gst_rate_override !== undefined && gst_rate_override !== null && gst_rate_override !== '') {
    const g = Number(gst_rate_override);
    if (!Number.isFinite(g) || g < 0 || g > 100) {
      throw new ValidationError('Variant GST rate must be between 0 and 100.');
    }
  }
}

async function assertUniqueSkuAndBarcode(client, sku, barcode, excludeId = null) {
  if (sku) {
    const sDup = await client.query(
      `SELECT id, sku FROM product_variants WHERE UPPER(sku) = UPPER($1)${excludeId ? ' AND id <> $2' : ''} LIMIT 1`,
      excludeId ? [sku, excludeId] : [sku]
    );
    if (sDup.rows[0]) throw new ConflictError(`SKU "${sku}" is already used by another item.`, 'DUPLICATE_SKU');
  }
  if (barcode) {
    const bDup = await client.query(
      `SELECT id FROM product_variants WHERE barcode = $1${excludeId ? ' AND id <> $2' : ''}
       UNION ALL
       SELECT variant_id AS id FROM variant_barcodes WHERE barcode = $1${excludeId ? ' AND variant_id <> $2' : ''}
       LIMIT 1`,
      excludeId ? [barcode, excludeId] : [barcode]
    );
    if (bDup.rows[0]) throw new ConflictError(`Barcode "${barcode}" is already assigned to another item.`, 'DUPLICATE_BARCODE');
  }
}

async function updateVariantById(variantId, payload = {}, actor) {
  assertValidPrices(payload);

  return db.withTransaction(async (client) => {
    const prevRes = await client.query('SELECT * FROM product_variants WHERE id = $1 FOR UPDATE', [variantId]);
    const prev = prevRes.rows[0];
    if (!prev) throw new NotFoundError('Product variant not found.');

    const nextSku = payload.sku !== undefined ? String(payload.sku || '').trim().toUpperCase() : prev.sku;
    if (!nextSku) throw new ValidationError('Variant SKU cannot be empty.');
    const nextBarcode = payload.barcode !== undefined ? normalizeBarcode(payload.barcode) || null : prev.barcode;

    await assertUniqueSkuAndBarcode(client, nextSku, nextBarcode, variantId);

    const pPrice = payload.purchase_price !== undefined ? round2(payload.purchase_price) : Number(prev.purchase_price);
    const sPrice = payload.selling_price !== undefined ? round2(payload.selling_price) : Number(prev.selling_price);
    const mrp = payload.mrp !== undefined ? round2(payload.mrp) : Number(prev.mrp);
    const gstOverride =
      payload.gst_rate_override !== undefined
        ? payload.gst_rate_override === '' || payload.gst_rate_override === null
          ? null
          : Number(payload.gst_rate_override)
        : prev.gst_rate_override;

    const attrs = payload.attributes !== undefined ? payload.attributes : prev.attributes;
    const vName = payload.variant_name
      ? String(payload.variant_name).trim()
      : Object.values(attrs || {}).filter(Boolean).join(' / ') || prev.variant_name;

    // Never mutate stock_qty on ordinary variant edits; stock changes require inventory transactions
    const upd = await client.query(
      `UPDATE product_variants SET
         variant_name = $2, sku = $3, barcode = $4, gtin14 = $5, attributes = $6,
         purchase_price = $7, mrp = $8, selling_price = $9, gst_rate_override = $10,
         low_stock_threshold = $11, status = $12, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        variantId,
        vName,
        nextSku,
        nextBarcode,
        nextBarcode ? toGtin14(nextBarcode) : null,
        JSON.stringify(attrs || {}),
        pPrice,
        mrp,
        sPrice,
        gstOverride,
        payload.low_stock_threshold !== undefined ? round3(payload.low_stock_threshold) : prev.low_stock_threshold,
        payload.status || prev.status,
      ]
    );

    const uRow = upd.rows[0];
    if (Number(prev.selling_price) !== Number(uRow.selling_price) || Number(prev.purchase_price) !== Number(uRow.purchase_price) || Number(prev.mrp) !== Number(uRow.mrp)) {
      await client.query(
        `INSERT INTO price_history
          (variant_id, old_purchase_price, new_purchase_price, old_selling_price, new_selling_price, old_mrp, new_mrp, reason, changed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'variant_edit',$8)`,
        [variantId, prev.purchase_price, uRow.purchase_price, prev.selling_price, uRow.selling_price, prev.mrp, uRow.mrp, actor.id]
      );
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'VARIANT_UPDATED',
      entityType: 'variant',
      entityId: variantId,
      summary: `Updated variant "${uRow.variant_name}" (SKU: ${uRow.sku}).`,
    });

    return stripFinancialFields(uRow, actor);
  });
}

module.exports = {
  generateUniqueSkus,
  listVariants,
  assertValidPrices,
  assertUniqueSkuAndBarcode,
  updateVariantById,
};
