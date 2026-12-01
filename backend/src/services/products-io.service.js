'use strict';

const ExcelJS = require('exceljs');
const db = require('../db/postgres');
const { saveProduct } = require('./products.service');
const { ValidationError } = require('../utils/errors');

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const s = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCsvTextToRows(csvText) {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new ValidationError('CSV must include a header row and at least one product row.');
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  return lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    if (obj.attributes_json) {
      try {
        obj.attributes = JSON.parse(obj.attributes_json);
      } catch {
        obj.attributes = {};
      }
    }
    return obj;
  });
}

function getProductImportCsvTemplate() {
  const headers = [
    'product_name', 'product_type', 'category_name', 'brand', 'unit_code', 'hsn_code', 'gst_rate',
    'variant_name', 'attributes_json', 'sku', 'barcode', 'purchase_price', 'mrp', 'selling_price',
    'stock_qty', 'low_stock_threshold', 'status',
  ];
  const sample1 = [
    'Cotton Casual Shirt', 'variant', 'Menswear', 'LoomCraft', 'pcs', '6205', '5',
    'M / Sky Blue', '{"Size":"M","Color":"Sky Blue"}', 'LCS-BLU-M', '', '450', '999', '799', '15', '5', 'active',
  ];
  const sample2 = [
    'Organic Toor Dal 1kg', 'standard', 'Grocery', 'NaturesBasket', 'pack', '0713', '5',
    'Default', '{}', 'DAL-TOOR-1K', '', '115', '175', '155', '40', '10', 'active',
  ];
  return [headers, sample1, sample2].map((r) => r.map(csvEscape).join(',')).join('\n') + '\n';
}

async function exportProductsCsv(canSeeCost = true) {
  const res = await db.query(
    `SELECT
       p.name AS product_name, p.product_type, c.name AS category_name, p.brand, p.unit_code,
       p.hsn_code, COALESCE(v.gst_rate_override, p.gst_rate) AS gst_rate,
       v.variant_name, v.attributes, v.sku, v.barcode,
       v.purchase_price, v.mrp, v.selling_price, v.stock_qty, v.low_stock_threshold, v.status
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.status <> 'archived' AND v.status <> 'archived'
     ORDER BY p.name ASC, v.is_default DESC, v.variant_name ASC`
  );

  const headers = [
    'product_name', 'product_type', 'category_name', 'brand', 'unit_code', 'hsn_code', 'gst_rate',
    'variant_name', 'attributes_json', 'sku', 'barcode',
    ...(canSeeCost ? ['purchase_price'] : []),
    'mrp', 'selling_price', 'stock_qty', 'low_stock_threshold', 'status',
  ];

  const lines = [headers.join(',')];
  for (const r of res.rows) {
    const rowVals = [
      r.product_name, r.product_type, r.category_name || '', r.brand || '', r.unit_code, r.hsn_code || '', r.gst_rate,
      r.variant_name, JSON.stringify(r.attributes || {}), r.sku, r.barcode || '',
      ...(canSeeCost ? [r.purchase_price] : []),
      r.mrp, r.selling_price, r.stock_qty, r.low_stock_threshold, r.status,
    ];
    lines.push(rowVals.map(csvEscape).join(','));
  }
  return lines.join('\n') + '\n';
}

async function exportProductsExcel(canSeeCost = true) {
  const res = await db.query(
    `SELECT
       p.name AS product_name, c.name AS category_name, p.brand, p.hsn_code, p.gst_rate,
       p.tax_inclusive, p.unit_code, v.variant_name, v.sku, v.barcode,
       v.purchase_price, v.weighted_avg_cost, v.mrp, v.selling_price,
       v.stock_qty, v.low_stock_threshold, v.status
     FROM product_variants v
     JOIN products p ON p.id = v.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.status <> 'archived' AND v.status <> 'archived'
     ORDER BY p.name ASC, v.variant_name ASC`
  );

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Products');
  const cols = [
    { header: 'Product Name', key: 'product_name', width: 28 },
    { header: 'Variant', key: 'variant_name', width: 18 },
    { header: 'Category', key: 'category_name', width: 18 },
    { header: 'Brand', key: 'brand', width: 16 },
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Barcode', key: 'barcode', width: 18 },
    { header: 'HSN', key: 'hsn_code', width: 12 },
    { header: 'GST %', key: 'gst_rate', width: 10 },
    ...(canSeeCost ? [{ header: 'Purchase Price', key: 'purchase_price', width: 14 }] : []),
    { header: 'MRP', key: 'mrp', width: 12 },
    { header: 'Selling Price', key: 'selling_price', width: 14 },
    { header: 'Stock Qty', key: 'stock_qty', width: 12 },
    { header: 'Unit', key: 'unit_code', width: 10 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  ws.columns = cols;
  ws.getRow(1).font = { bold: true };
  res.rows.forEach((r) => ws.addRow(r));
  return wb.xlsx.writeBuffer();
}

async function importProductsFromRows(rows = [], actor) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new ValidationError('Provide at least one product row to import.');
  }

  const seenSkus = new Set();
  const seenBarcodes = new Set();
  const errors = [];

  rows.forEach((row, idx) => {
    const lineNo = idx + 1;
    if (!String(row.name || row.product_name || '').trim()) {
      errors.push({ row: lineNo, message: 'Product name is required.' });
    }
    const sp = row.selling_price !== undefined && row.selling_price !== '' ? Number(row.selling_price) : 0;
    const pp = row.purchase_price !== undefined && row.purchase_price !== '' ? Number(row.purchase_price) : 0;
    if (!Number.isFinite(sp) || sp < 0 || !Number.isFinite(pp) || pp < 0) {
      errors.push({ row: lineNo, message: 'Prices must be valid non-negative numbers.' });
    }
    const sku = String(row.sku || '').trim().toUpperCase();
    if (sku) {
      if (seenSkus.has(sku)) errors.push({ row: lineNo, message: `Duplicate SKU "${sku}" in import file.` });
      seenSkus.add(sku);
    }
    const barcode = String(row.barcode || '').trim();
    if (barcode) {
      if (seenBarcodes.has(barcode)) errors.push({ row: lineNo, message: `Duplicate barcode "${barcode}" in import file.` });
      seenBarcodes.add(barcode);
    }
  });

  if (errors.length) {
    throw new ValidationError('Product import validation failed.', 'IMPORT_VALIDATION_FAILED', errors);
  }

  // Group rows sharing the same product_name into multi-variant products cleanly
  const grouped = new Map();
  for (const row of rows) {
    const pName = String(row.name || row.product_name).trim();
    const key = pName.toLowerCase();
    if (!grouped.has(key)) {
      grouped.set(key, { base: row, name: pName, variants: [] });
    }
    grouped.get(key).variants.push({
      variant_name: row.variant_name || 'Default',
      sku: row.sku || '',
      barcode: row.barcode || '',
      auto_generate_barcode: Boolean(row.auto_generate_barcode === true || row.auto_generate_barcode === 'true'),
      attributes: row.attributes || {},
      purchase_price: Number(row.purchase_price || 0),
      mrp: Number(row.mrp || row.selling_price || 0),
      selling_price: Number(row.selling_price || 0),
      stock_qty: Number(row.stock_qty || 0),
      low_stock_threshold: Number(row.low_stock_threshold ?? 5),
      status: row.status || 'active',
    });
  }

  return db.withTransaction(async (client) => {
    const created = [];
    let variantTotal = 0;
    for (const grp of grouped.values()) {
      const row = grp.base;
      let categoryId = row.category_id || null;
      if (!categoryId && row.category_name) {
        const cName = String(row.category_name).trim();
        const cRes = await client.query('SELECT id FROM categories WHERE LOWER(name) = LOWER($1) LIMIT 1', [cName]);
        if (cRes.rows[0]) {
          categoryId = cRes.rows[0].id;
        } else {
          const slug = `${cName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
          const insC = await client.query('INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id', [cName, slug]);
          categoryId = insC.rows[0].id;
        }
      }

      const prod = await saveProduct(
        null,
        {
          name: grp.name,
          product_type: row.product_type || (grp.variants.length > 1 ? 'variant' : 'standard'),
          category_id: categoryId,
          brand: row.brand || '',
          hsn_code: row.hsn_code || '',
          gst_rate: Number(row.gst_rate || 0),
          tax_inclusive: row.tax_inclusive !== false && row.tax_inclusive !== 'false',
          unit_code: row.unit_code || 'pcs',
          variants: grp.variants,
        },
        actor
      );
      variantTotal += grp.variants.length;
      created.push(prod);
    }
    return { importedCount: created.length, importedVariantsCount: variantTotal, items: created };
  });
}

module.exports = {
  exportProductsCsv,
  exportProductsExcel,
  getProductImportCsvTemplate,
  parseCsvTextToRows,
  importProductsFromRows,
};
