'use strict';

const db = require('../db/postgres');
const { stripFinancialFields } = require('../config/permissions');
const {
  normalizeBarcode,
  buildStoreBarcode,
  renderCode128Svg,
  renderCode128Png,
} = require('../domain/barcodes');
const { generateBarcodeLabelsPdf } = require('../domain/barcode-labels-pdf');
const { NotFoundError, ValidationError } = require('../utils/errors');

async function lookupVariantByBarcode(rawCode, user) {
  const code = normalizeBarcode(rawCode);
  if (!code) throw new ValidationError('Scan or enter a barcode / SKU.');

  const res = await db.query(
    `SELECT
       v.*,
       p.name AS product_name,
       p.brand,
       p.category_id,
       c.name AS category_name,
       p.hsn_code,
       COALESCE(v.gst_rate_override, p.gst_rate) AS gst_rate,
       p.gst_rate AS product_gst_rate,
       p.tax_inclusive,
       p.supply_nature,
       p.unit_code,
       p.track_inventory,
       p.allow_negative_stock,
       p.image_url,
       p.status AS product_status
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE (
       v.barcode = $1
       OR UPPER(v.sku) = UPPER($1)
       OR EXISTS (SELECT 1 FROM variant_barcodes vb WHERE vb.variant_id = v.id AND vb.barcode = $1)
     )
     AND v.status = 'active'
     AND p.status = 'active'
     LIMIT 1`,
    [code]
  );

  const variant = res.rows[0];
  if (!variant) {
    throw new NotFoundError(`No active product found for barcode or SKU "${code}".`);
  }

  const shopRes = await db.query('SELECT allow_negative_stock_global FROM shop_settings WHERE id = 1');
  const allowNeg = Boolean(variant.allow_negative_stock || shopRes.rows[0]?.allow_negative_stock_global);
  const availableForSale = !variant.track_inventory || allowNeg || Number(variant.stock_qty) > 0;

  return stripFinancialFields(
    {
      ...variant,
      allow_negative_effective: allowNeg,
      available_for_sale: availableForSale,
    },
    user
  );
}

async function generateUniqueBarcodes(count = 1) {
  const qty = Math.min(Math.max(1, parseInt(count, 10) || 1), 200);
  const shopRes = await db.query('SELECT barcode_prefix FROM shop_settings WHERE id = 1');
  const prefix = shopRes.rows[0]?.barcode_prefix || '200';

  return db.withTransaction(async (client) => {
    const generated = [];
    for (let i = 0; i < qty; i += 1) {
      let candidate = '';
      let attempts = 0;
      while (!candidate && attempts < 20) {
        attempts += 1;
        const seqRes = await client.query(
          `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding, updated_at)
           VALUES ('barcode:store', $1, 'GLOBAL', 1, 9, NOW())
           ON CONFLICT (sequence_key)
           DO UPDATE SET last_value = invoice_sequences.last_value + 1, updated_at = NOW()
           RETURNING last_value`,
          [prefix]
        );
        const tryCode = buildStoreBarcode(prefix, seqRes.rows[0].last_value);
        const clash = await client.query(
          `SELECT 1 FROM product_variants WHERE barcode = $1
           UNION ALL
           SELECT 1 FROM variant_barcodes WHERE barcode = $1
           LIMIT 1`,
          [tryCode]
        );
        if (clash.rows.length === 0) candidate = tryCode;
      }
      if (!candidate) throw new Error('Could not allocate unique barcode.');
      const svg = renderCode128Svg(candidate);
      generated.push({ barcode: candidate, svg });
    }
    return generated;
  });
}

async function renderSingleBarcodePreview(barcode, format = 'svg') {
  const clean = normalizeBarcode(barcode);
  if (!clean) throw new ValidationError('Barcode value is required.');
  if (format === 'png') {
    return renderCode128Png(clean);
  }
  return renderCode128Svg(clean);
}

async function buildLabelsPdfForVariants(labelRequests = [], customConfig = {}) {
  if (!Array.isArray(labelRequests) || !labelRequests.length) {
    throw new ValidationError('Provide at least one variant to print barcode labels.');
  }
  const variantIds = [...new Set(labelRequests.map((r) => r.variant_id).filter(Boolean))];
  const dbRes = variantIds.length
    ? await db.query(
        `SELECT v.id, v.variant_name, v.sku, v.barcode, v.mrp, v.selling_price, p.name AS product_name
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         WHERE v.id = ANY($1::uuid[])`,
        [variantIds]
      )
    : { rows: [] };
  const map = new Map(dbRes.rows.map((r) => [r.id, r]));

  const items = labelRequests.map((reqItem) => {
    const found = map.get(reqItem.variant_id) || reqItem;
    const barcode = normalizeBarcode(reqItem.barcode || found.barcode || found.sku);
    if (!barcode) {
      throw new ValidationError(`Variant "${found.product_name || found.id}" does not have a barcode.`);
    }
    return {
      product_name: found.product_name || reqItem.product_name || 'Item',
      variant_name: found.variant_name || reqItem.variant_name || '',
      sku: found.sku || reqItem.sku || '',
      barcode,
      mrp: Number(found.mrp ?? reqItem.mrp ?? 0),
      selling_price: Number(found.selling_price ?? reqItem.selling_price ?? 0),
      copies: Number(reqItem.copies ?? reqItem.quantity ?? 1),
    };
  });

  const shopRes = await db.query('SELECT shop_name, currency_symbol, barcode_label_config FROM shop_settings WHERE id = 1');
  const shop = shopRes.rows[0] || {};
  const mergedConfig = { ...(shop.barcode_label_config || {}), ...(customConfig || {}) };
  return generateBarcodeLabelsPdf(items, mergedConfig, shop);
}

async function assignBulkBarcodes({ variant_ids = [], only_missing = true } = {}, actor) {
  const shopRes = await db.query('SELECT barcode_prefix FROM shop_settings WHERE id = 1');
  const prefix = shopRes.rows[0]?.barcode_prefix || '200';

  return db.withTransaction(async (client) => {
    let targetRes;
    if (Array.isArray(variant_ids) && variant_ids.length > 0) {
      targetRes = await client.query(
        `SELECT v.id, v.sku, v.barcode, v.variant_name, p.name AS product_name
         FROM product_variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = ANY($1::uuid[]) AND v.status <> 'archived'
         FOR UPDATE OF v`,
        [variant_ids]
      );
    } else {
      targetRes = await client.query(
        `SELECT v.id, v.sku, v.barcode, v.variant_name, p.name AS product_name
         FROM product_variants v JOIN products p ON p.id = v.product_id
         WHERE v.status = 'active' AND p.status = 'active' AND (v.barcode IS NULL OR v.barcode = '')
         ORDER BY p.name ASC LIMIT 200
         FOR UPDATE OF v`
      );
    }

    const targets = only_missing
      ? targetRes.rows.filter((r) => !r.barcode || !String(r.barcode).trim())
      : targetRes.rows;

    const assigned = [];
    for (const row of targets) {
      let candidate = '';
      for (let attempt = 0; attempt < 25 && !candidate; attempt += 1) {
        const seqRes = await client.query(
          `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding, updated_at)
           VALUES ('barcode:store', $1, 'GLOBAL', 1, 9, NOW())
           ON CONFLICT (sequence_key) DO UPDATE SET last_value = invoice_sequences.last_value + 1, updated_at = NOW()
           RETURNING last_value`,
          [prefix]
        );
        const tryCode = buildStoreBarcode(prefix, seqRes.rows[0].last_value);
        const clash = await client.query(
          `SELECT 1 FROM product_variants WHERE barcode = $1
           UNION ALL SELECT 1 FROM variant_barcodes WHERE barcode = $1 LIMIT 1`,
          [tryCode]
        );
        if (clash.rows.length === 0) candidate = tryCode;
      }
      if (!candidate) throw new ValidationError('Could not allocate unique barcode.');
      await client.query(
        'UPDATE product_variants SET barcode = $2, updated_at = NOW() WHERE id = $1',
        [row.id, candidate]
      );
      assigned.push({
        variant_id: row.id,
        product_name: row.product_name,
        variant_name: row.variant_name,
        sku: row.sku,
        barcode: candidate,
        svg: renderCode128Svg(candidate),
      });
    }

    if (assigned.length > 0 && actor) {
      const { writeAuditLog } = require('../utils/audit');
      await writeAuditLog(client, {
        actorId: actor.id,
        actorName: actor.full_name,
        action: 'BARCODES_BULK_ASSIGNED',
        entityType: 'barcode',
        summary: `Generated and assigned ${assigned.length} Code 128 barcode(s).`,
      });
    }

    return { assignedCount: assigned.length, items: assigned };
  });
}

module.exports = {
  lookupVariantByBarcode,
  generateUniqueBarcodes,
  renderSingleBarcodePreview,
  buildLabelsPdfForVariants,
  assignBulkBarcodes,
};
