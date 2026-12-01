'use strict';

const db = require('../db/postgres');
const { stripFinancialFields } = require('../config/permissions');
const { normalizeBarcode, toGtin14, buildStoreBarcode } = require('../domain/barcodes');
const { round2, round3 } = require('../domain/tax-engine');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

const { assertValidPrices, assertUniqueSkuAndBarcode } = require('./variants.service');

function slugifyProduct(name) {
  return (
    String(name || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `prod-${Date.now()}`
  );
}

async function getCatalogSummary(user) {
  const res = await db.query(
    `SELECT
       COUNT(DISTINCT p.id) FILTER (WHERE p.status <> 'archived')::int AS total_products,
       COUNT(DISTINCT p.id) FILTER (WHERE p.status = 'active')::int AS active_products,
       COUNT(DISTINCT p.id) FILTER (WHERE p.status = 'inactive')::int AS inactive_products,
       COUNT(DISTINCT p.id) FILTER (WHERE p.status <> 'archived' AND p.has_variants = TRUE)::int AS variant_products,
       COUNT(v.id) FILTER (WHERE v.status <> 'archived' AND p.status <> 'archived')::int AS total_variants,
       COUNT(v.id) FILTER (WHERE v.status = 'active' AND p.status = 'active' AND (v.barcode IS NULL OR v.barcode = ''))::int AS missing_barcode_count,
       COUNT(v.id) FILTER (WHERE v.status = 'active' AND p.status = 'active' AND v.stock_qty <= v.low_stock_threshold AND v.stock_qty > 0)::int AS low_stock_variants,
       COUNT(v.id) FILTER (WHERE v.status = 'active' AND p.status = 'active' AND v.stock_qty <= 0)::int AS out_of_stock_variants,
       COALESCE(SUM(v.stock_qty) FILTER (WHERE v.status = 'active' AND p.status = 'active'), 0)::numeric(14,3) AS total_stock_units,
       COALESCE(SUM(GREATEST(v.stock_qty, 0) * v.selling_price) FILTER (WHERE v.status = 'active' AND p.status = 'active'), 0)::numeric(14,2) AS retail_valuation,
       COALESCE(SUM(GREATEST(v.stock_qty, 0) * (CASE WHEN v.weighted_avg_cost > 0 THEN v.weighted_avg_cost ELSE v.purchase_price END)) FILTER (WHERE v.status = 'active' AND p.status = 'active'), 0)::numeric(14,2) AS cost_valuation
     FROM products p
     LEFT JOIN product_variants v ON v.product_id = p.id`
  );
  return stripFinancialFields(res.rows[0] || {}, user);
}

function buildVariantDisplayName(attributes = {}, explicitName = '') {
  if (explicitName && String(explicitName).trim()) return String(explicitName).trim();
  const vals = Object.values(attributes || {}).map((v) => String(v || '').trim()).filter(Boolean);
  return vals.length ? vals.join(' / ') : 'Default';
}

async function listProducts(queryOpts = {}, user) {
  const page = Math.max(1, parseInt(queryOpts.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(queryOpts.limit, 10) || 25));
  const status = queryOpts.status || 'active';
  const conds = [];
  const params = [];

  if (status !== 'all') {
    params.push(status);
    conds.push(`p.status = $${params.length}`);
  } else {
    conds.push(`p.status <> 'archived'`);
  }

  if (queryOpts.category_id) {
    params.push(queryOpts.category_id);
    conds.push(`p.category_id = $${params.length}`);
  }

  if (queryOpts.product_type) {
    params.push(queryOpts.product_type);
    conds.push(`p.product_type = $${params.length}`);
  }

  if (queryOpts.brand) {
    params.push(String(queryOpts.brand).trim());
    conds.push(`LOWER(p.brand) = LOWER($${params.length})`);
  }

  if (queryOpts.stock_filter === 'low') {
    conds.push(`EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'active' AND pv.stock_qty <= pv.low_stock_threshold AND pv.stock_qty > 0)`);
  } else if (queryOpts.stock_filter === 'out') {
    conds.push(`EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.status = 'active' AND pv.stock_qty <= 0)`);
  }

  if (queryOpts.search) {
    params.push(`%${String(queryOpts.search).trim()}%`);
    const idx = params.length;
    conds.push(
      `(p.name ILIKE $${idx} OR p.brand ILIKE $${idx} OR p.hsn_code ILIKE $${idx} OR EXISTS (
        SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND (pv.sku ILIKE $${idx} OR pv.barcode ILIKE $${idx} OR pv.variant_name ILIKE $${idx})
      ))`
    );
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const sortMap = {
    name_asc: 'p.name ASC',
    name_desc: 'p.name DESC',
    newest: 'p.created_at DESC',
    updated: 'p.updated_at DESC',
    price_asc: `(SELECT MIN(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status <> 'archived') ASC NULLS LAST`,
    price_desc: `(SELECT MAX(pv.selling_price) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status <> 'archived') DESC NULLS LAST`,
    stock_asc: `(SELECT COALESCE(SUM(pv.stock_qty), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.status <> 'archived') ASC`,
  };
  const orderBy = sortMap[queryOpts.sort] || 'p.updated_at DESC';

  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM products p ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  const listParams = [...params, limit, (page - 1) * limit];
  const res = await db.query(
    `SELECT
       p.*,
       c.name AS category_name,
       COALESCE(
         (SELECT json_agg(pv ORDER BY pv.is_default DESC, pv.variant_name ASC)
          FROM product_variants pv
          WHERE pv.product_id = p.id AND pv.status <> 'archived'),
         '[]'::json
       ) AS variants
     FROM products p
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

async function getProductById(productId, user) {
  const res = await db.query(
    `SELECT p.*, c.name AS category_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = $1`,
    [productId]
  );
  const product = res.rows[0];
  if (!product) throw new NotFoundError('Product not found.');

  const [varRes, histRes, movRes] = await Promise.all([
    db.query(
      `SELECT * FROM product_variants WHERE product_id = $1 AND status <> 'archived' ORDER BY is_default DESC, variant_name ASC`,
      [productId]
    ),
    db.query(
      `SELECT ph.*, pv.variant_name, pv.sku, u.full_name AS changed_by_name
       FROM price_history ph
       JOIN product_variants pv ON pv.id = ph.variant_id
       LEFT JOIN users u ON u.id = ph.changed_by
       WHERE pv.product_id = $1
       ORDER BY ph.created_at DESC LIMIT 25`,
      [productId]
    ),
    db.query(
      `SELECT sm.*, pv.variant_name, pv.sku
       FROM stock_movements sm
       JOIN product_variants pv ON pv.id = sm.variant_id
       WHERE pv.product_id = $1
       ORDER BY sm.created_at DESC LIMIT 25`,
      [productId]
    ),
  ]);
  return stripFinancialFields(
    {
      ...product,
      variants: varRes.rows,
      price_history: histRes.rows,
      recent_stock_movements: movRes.rows,
    },
    user
  );
}

async function saveProduct(productId, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  if (!name) throw new ValidationError('Product name is required.');
  const gstRate = Number(payload.gst_rate ?? 0);
  if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
    throw new ValidationError('GST rate must be between 0 and 100.', 'INVALID_GST_RATE');
  }

  const rawVariants = Array.isArray(payload.variants) && payload.variants.length
    ? payload.variants
    : [
        {
          id: payload.default_variant_id || undefined,
          variant_name: 'Default',
          sku: payload.sku,
          barcode: payload.barcode,
          auto_generate_barcode: payload.auto_generate_barcode,
          attributes: payload.attributes || {},
          purchase_price: payload.purchase_price ?? 0,
          mrp: payload.mrp ?? payload.selling_price ?? 0,
          selling_price: payload.selling_price ?? 0,
          gst_rate_override: payload.gst_rate_override,
          stock_qty: payload.stock_qty ?? 0,
          low_stock_threshold: payload.low_stock_threshold ?? 5,
          batch_number: payload.batch_number || '',
          mfg_date: payload.mfg_date || null,
          expiry_date: payload.expiry_date || null,
          is_default: true,
        },
      ];

  rawVariants.forEach((v) => assertValidPrices(v));
  const seenSkus = new Set();
  const seenBarcodes = new Set();
  for (const v of rawVariants) {
    const s = String(v.sku || '').trim().toUpperCase();
    if (s) {
      if (seenSkus.has(s)) throw new ConflictError(`Duplicate SKU "${s}" in product variants.`, 'DUPLICATE_SKU');
      seenSkus.add(s);
    }
    const b = normalizeBarcode(v.barcode);
    if (b) {
      if (seenBarcodes.has(b)) throw new ConflictError(`Duplicate barcode "${b}" in product variants.`, 'DUPLICATE_BARCODE');
      seenBarcodes.add(b);
    }
  }

  return db.withTransaction(async (client) => {
    const dupName = await client.query(
      `SELECT id FROM products WHERE LOWER(name) = LOWER($1) AND status <> 'archived'${productId ? ' AND id <> $2' : ''} LIMIT 1`,
      productId ? [name, productId] : [name]
    );
    if (dupName.rows[0]) throw new ConflictError(`Product "${name}" already exists.`, 'DUPLICATE_PRODUCT_NAME');

    const shopRes = await client.query('SELECT barcode_prefix, allow_negative_stock_global FROM shop_settings WHERE id = 1');
    const barcodePrefix = shopRes.rows[0]?.barcode_prefix || '200';
    const allowNegGlobal = Boolean(shopRes.rows[0]?.allow_negative_stock_global);
    const slug = slugifyProduct(payload.slug || name);
    const hasVariants = Boolean(
      payload.product_type === 'variant' || rawVariants.length > 1 || Object.keys(rawVariants[0]?.attributes || {}).length > 0
    );
    const productType = ['standard', 'variant', 'weighted', 'service'].includes(payload.product_type)
      ? payload.product_type
      : hasVariants ? 'variant' : 'standard';

    let product;
    if (!productId) {
      const ins = await client.query(
        `INSERT INTO products
          (name, slug, category_id, brand, description, product_type, hsn_code, gst_rate, tax_inclusive,
           supply_nature, unit_code, track_inventory, allow_negative_stock, has_variants,
           custom_metadata, image_url, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
        [
          name, slug, payload.category_id || null, String(payload.brand || '').trim(),
          String(payload.description || '').trim(), productType, String(payload.hsn_code || '').trim(),
          gstRate, payload.tax_inclusive !== false, payload.supply_nature || 'taxable', payload.unit_code || 'pcs',
          payload.track_inventory !== false, Boolean(payload.allow_negative_stock),
          hasVariants, JSON.stringify(payload.custom_metadata || {}),
          String(payload.image_url || '').trim(), payload.status || 'active', actor.id,
        ]
      );
      product = ins.rows[0];
    } else {
      const upd = await client.query(
        `UPDATE products SET
           name=$2, slug=$3, category_id=$4, brand=$5, description=$6, product_type=$7, hsn_code=$8,
           gst_rate=$9, tax_inclusive=$10, supply_nature=$11, unit_code=$12,
           track_inventory=$13, allow_negative_stock=$14, has_variants=$15,
           custom_metadata=$16, image_url=$17, status=$18, updated_at=NOW()
         WHERE id=$1 RETURNING *`,
        [
          productId, name, slug, payload.category_id || null, String(payload.brand || '').trim(),
          String(payload.description || '').trim(), productType, String(payload.hsn_code || '').trim(),
          gstRate, payload.tax_inclusive !== false, payload.supply_nature || 'taxable', payload.unit_code || 'pcs',
          payload.track_inventory !== false, Boolean(payload.allow_negative_stock),
          hasVariants, JSON.stringify(payload.custom_metadata || {}),
          String(payload.image_url || '').trim(), payload.status || 'active',
        ]
      );
      if (!upd.rows[0]) throw new NotFoundError('Product not found.');
      product = upd.rows[0];
    }

    const savedVariants = await upsertProductVariants(client, product, rawVariants, barcodePrefix, allowNegGlobal, actor);
    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: productId ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
      entityType: 'product', entityId: product.id,
      summary: `${productId ? 'Updated' : 'Created'} product "${product.name}" (${savedVariants.length} variant(s)).`,
    });
    return stripFinancialFields({ ...product, variants: savedVariants }, actor);
  });
}


async function upsertProductVariants(client, product, rawVariants, barcodePrefix, allowNegGlobal, actor) {
  let defaultEditVarId = null;
  if (rawVariants.length === 1 && !rawVariants[0].id) {
    const existingDef = await client.query(
      'SELECT id FROM product_variants WHERE product_id = $1 AND status <> $2 ORDER BY is_default DESC LIMIT 1',
      [product.id, 'archived']
    );
    if (existingDef.rows.length === 1 && !product.has_variants) defaultEditVarId = existingDef.rows[0].id;
  }

  const saved = [];
  for (let idx = 0; idx < rawVariants.length; idx += 1) {
    const v = rawVariants[idx];
    const varId = v.id || (idx === 0 ? defaultEditVarId : null);
    let sku = String(v.sku || '').trim().toUpperCase();
    if (!sku && !varId) {
      const sRes = await client.query(
        `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding)
         VALUES ('sku:auto', 'SKU', 'GLOBAL', 1, 5)
         ON CONFLICT (sequence_key) DO UPDATE SET last_value = invoice_sequences.last_value + 1 RETURNING last_value`
      );
      sku = `SKU-${String(sRes.rows[0].last_value).padStart(5, '0')}`;
    }

    let barcode = normalizeBarcode(v.barcode);
    if (!barcode && v.auto_generate_barcode) {
      const bRes = await client.query(
        `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding)
         VALUES ('barcode:store', $1, 'GLOBAL', 1, 9)
         ON CONFLICT (sequence_key) DO UPDATE SET last_value = invoice_sequences.last_value + 1 RETURNING last_value`,
        [barcodePrefix]
      );
      barcode = buildStoreBarcode(barcodePrefix, bRes.rows[0].last_value);
    }

    const pPrice = round2(v.purchase_price ?? 0);
    const sPrice = round2(v.selling_price ?? 0);
    const mrp = round2(v.mrp ?? sPrice);
    const gstOver = v.gst_rate_override !== undefined && v.gst_rate_override !== null && v.gst_rate_override !== '' ? Number(v.gst_rate_override) : null;
    const vName = buildVariantDisplayName(v.attributes, v.variant_name);

    if (!varId) {
      await assertUniqueSkuAndBarcode(client, sku, barcode, null);
      const openQty = round3(v.stock_qty ?? 0);
      if (openQty < 0 && !product.allow_negative_stock && !allowNegGlobal) {
        throw new ValidationError('Opening stock quantity cannot be negative.');
      }
      const ins = await client.query(
        `INSERT INTO product_variants
          (product_id, variant_name, sku, barcode, gtin14, attributes, purchase_price, weighted_avg_cost,
           mrp, selling_price, gst_rate_override, stock_qty, low_stock_threshold, batch_number, mfg_date, expiry_date, is_default, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
        [
          product.id, vName, sku, barcode || null, barcode ? toGtin14(barcode) : null,
          JSON.stringify(v.attributes || {}), pPrice, mrp, sPrice, gstOver, openQty,
          round3(v.low_stock_threshold ?? 5), String(v.batch_number || '').trim(),
          v.mfg_date || null, v.expiry_date || null, idx === 0 || Boolean(v.is_default), v.status || 'active',
        ]
      );
      if (openQty !== 0 && product.track_inventory) {
        await client.query(
          `INSERT INTO stock_movements
            (variant_id, movement_type, quantity_change, previous_qty, new_qty, unit_cost,
             reference_type, reference_id, reference_number, notes, created_by, created_by_name)
           VALUES ($1,'opening',$2,0,$2,$3,'product',$4,$5,'Opening stock',$6,$7)`,
          [ins.rows[0].id, openQty, pPrice, product.id, sku, actor.id, actor.full_name]
        );
      }
      saved.push(ins.rows[0]);
    } else {
      const prevRes = await client.query('SELECT * FROM product_variants WHERE id = $1 FOR UPDATE', [varId]);
      const prev = prevRes.rows[0];
      if (!prev) throw new NotFoundError(`Variant ${varId} not found.`);
      const nextSku = sku || prev.sku;
      const nextBc = v.barcode !== undefined ? barcode || null : prev.barcode;
      await assertUniqueSkuAndBarcode(client, nextSku, nextBc, varId);

      const upd = await client.query(
        `UPDATE product_variants SET
           variant_name=$2, sku=$3, barcode=$4, gtin14=$5, attributes=$6, purchase_price=$7,
           weighted_avg_cost=CASE WHEN weighted_avg_cost=0 THEN $7 ELSE weighted_avg_cost END,
           mrp=$8, selling_price=$9, gst_rate_override=$10, low_stock_threshold=$11, batch_number=$12,
           mfg_date=$13, expiry_date=$14, status=$15, updated_at=NOW()
         WHERE id=$1 RETURNING *`,
        [
          varId, vName, nextSku, nextBc, nextBc ? toGtin14(nextBc) : null,
          JSON.stringify(v.attributes ?? prev.attributes ?? {}),
          v.purchase_price !== undefined ? pPrice : prev.purchase_price,
          v.mrp !== undefined ? mrp : prev.mrp,
          v.selling_price !== undefined ? sPrice : prev.selling_price,
          v.gst_rate_override !== undefined ? gstOver : prev.gst_rate_override,
          v.low_stock_threshold !== undefined ? round3(v.low_stock_threshold) : prev.low_stock_threshold,
          v.batch_number !== undefined ? String(v.batch_number || '').trim() : prev.batch_number,
          v.mfg_date !== undefined ? v.mfg_date || null : prev.mfg_date,
          v.expiry_date !== undefined ? v.expiry_date || null : prev.expiry_date,
          v.status || prev.status,
        ]
      );
      const uRow = upd.rows[0];
      if (Number(prev.selling_price) !== Number(uRow.selling_price) || Number(prev.purchase_price) !== Number(uRow.purchase_price) || Number(prev.mrp) !== Number(uRow.mrp)) {
        await client.query(
          `INSERT INTO price_history
            (variant_id, old_purchase_price, new_purchase_price, old_selling_price, new_selling_price, old_mrp, new_mrp, reason, changed_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'product_edit',$8)`,
          [varId, prev.purchase_price, uRow.purchase_price, prev.selling_price, uRow.selling_price, prev.mrp, uRow.mrp, actor.id]
        );
      }
      saved.push(uRow);
    }
  }
  return saved;
}

async function archiveProduct(productId, status = 'archived', actor) {
  if (!['active', 'inactive', 'archived'].includes(status)) throw new ValidationError('Invalid status.');
  return db.withTransaction(async (client) => {
    const upd = await client.query('UPDATE products SET status=$2, updated_at=NOW() WHERE id=$1 RETURNING *', [productId, status]);
    if (!upd.rows[0]) throw new NotFoundError('Product not found.');
    await client.query('UPDATE product_variants SET status=$2, updated_at=NOW() WHERE product_id=$1', [productId, status]);
    await writeAuditLog(client, {
      actorId: actor.id, actorName: actor.full_name, action: `PRODUCT_${status.toUpperCase()}`,
      entityType: 'product', entityId: productId, summary: `Set status of "${upd.rows[0].name}" to ${status}.`,
    });
    return upd.rows[0];
  });
}

async function deleteOrArchiveProduct(productId, actor) {
  const archived = await archiveProduct(productId, 'archived', actor);
  return { archived: true, deleted: false, product: archived };
}

module.exports = { getCatalogSummary, listProducts, getProductById, saveProduct, archiveProduct, deleteOrArchiveProduct };

