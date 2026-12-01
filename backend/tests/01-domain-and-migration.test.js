'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';

const test = require('node:test');
const assert = require('node:assert/strict');

const { computeLineTax, netTaxHeads, round2 } = require('../src/domain/tax-engine');
const { validateGstin, isInterStateSupply, splitGstAmount } = require('../src/domain/gst');
const { isValidGtin, toGtin14, buildStoreBarcode, renderCode128Svg } = require('../src/domain/barcodes');
const { generateBarcodeLabelsPdf } = require('../src/domain/barcode-labels-pdf');
const { migrateFromSnapshotObject } = require('../scripts/migrate-mongo-to-supabase');
const { closeDb, query } = require('../src/db/postgres');

test.after(async () => {
  await closeDb();
});

test('Posnic preserved line-tax engine handles inclusive & exclusive GST with fixed & % discounts', () => {
  // Exclusive: 2 units @ Rs.500, 10% discount -> taxable 900, 12% GST = 108, total 1008
  const ex = computeLineTax({
    sellingPrice: 500,
    itemQuantity: 2,
    itemTax: 12,
    taxType: 'exclusive',
    discountAmount: 0,
    discountPercentage: 10,
  });
  assert.equal(ex.taxableAmount, 900);
  assert.equal(ex.tax, 108);
  assert.equal(ex.total, 1008);

  // Inclusive: 2 units @ Rs.105 (5% GST inclusive) -> total 210, taxable 200, tax 10
  const inc = computeLineTax({
    sellingPrice: 105,
    itemQuantity: 2,
    itemTax: 5,
    taxType: 'inclusive',
    discountAmount: 0,
    discountPercentage: 0,
  });
  assert.equal(inc.total, 210);
  assert.equal(inc.taxableAmount, 200);
  assert.equal(inc.tax, 10);
});

test('Posnic statutory GST ITC netting never cross-offsets CGST against SGST', () => {
  const res = netTaxHeads(
    { igst: 0, cgst: 100, sgst: 100 },
    { igst: 50, cgst: 120, sgst: 20 }
  );
  // IGST credit (50) offsets CGST (50 -> rem 50). CGST credit (120) offsets remaining CGST (50 -> 0, 70 left).
  // Remaining CGST credit (70) CANNOT offset SGST liability (100)! SGST credit (20) reduces SGST to 80.
  assert.equal(res.net.cgst, 0);
  assert.equal(res.net.sgst, 80);
  assert.equal(res.net.igst, 0);
  assert.equal(res.creditCarried, 70);
});

test('GSTIN validation, state detection & intra/inter-state split work accurately', () => {
  const parsed = validateGstin('27AABCU9603R1ZM', 'Maharashtra');
  assert.equal(parsed.stateCode, '27');
  assert.equal(isInterStateSupply('27', 'Karnataka', '29AABCU9603R1ZK'), true);
  assert.equal(isInterStateSupply('27', 'Maharashtra', '27AABCU9603R1ZM'), false);

  const intra = splitGstAmount(99.99, false);
  assert.equal(round2(intra.cgst + intra.sgst), 99.99);
  assert.equal(intra.igst, 0);

  const inter = splitGstAmount(99.99, true);
  assert.equal(inter.igst, 99.99);
  assert.equal(inter.cgst, 0);
});

test('GTIN validation, Code 128 generation & printable barcode label PDF rendering', async () => {
  const code = buildStoreBarcode('200', 42);
  assert.equal(code.length, 13);
  assert.equal(isValidGtin(code), true);
  assert.equal(toGtin14(code).length, 14);

  const svg = renderCode128Svg('SKU-KURTA-XL');
  assert.ok(svg.includes('<svg'));

  const pdf = await generateBarcodeLabelsPdf(
    [{ product_name: 'Cotton Kurta', variant_name: 'XL / Maroon', barcode: code, mrp: 999, selling_price: 799, copies: 4 }],
    { layout: '38x25mm', showShopName: true, showMrp: true, showSellingPrice: true },
    { shop_name: 'Bazaar Silk House' }
  );
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 4).toString('utf8'), '%PDF');
});

test('MongoDB-to-Supabase PostgreSQL migration validates & reconciles stock, balances, and totals', async () => {
  const sampleMongo = {
    categories: [{ _id: '65f000000000000000000001', name: 'Ethnic Wear', description: 'Kurtas & Sarees' }],
    items: [
      {
        _id: '65f000000000000000000011',
        name: 'Linen Kurta',
        category_id: '65f000000000000000000001',
        itemid: 'LK-001',
        barcode_id: '8901234567890',
        company_price: 450,
        mrp_price: 999,
        selling_price: 850,
        available_quantity: 18,
        tax: 5,
        tax_type: 'inclusive',
        hsncode: '6205',
      },
    ],
    customers: [{ _id: '65f000000000000000000021', name: 'Aarti Joshi', phone: '9876543210', currentBalance: 350, totalSpent: 2500 }],
    suppliers: [{ _id: '65f000000000000000000031', name: 'Surat Textiles', phone: '9822001122', balance: 4200 }],
    expenses: [{ _id: '65f000000000000000000041', category: 'Shop Rent', type: 'Monthly Rent', amount: 12000, date: '2026-11-01' }],
    sales: [{ _id: '65f000000000000000000051', sales_id: 'S000101', customer_id: '65f000000000000000000021', customer_name: 'Aarti Joshi', sales_total: 1700, tax: 80.95, total_companyprice: 900, payment_pending: 350, date: '2026-11-15T10:00:00Z' }],
  };

  const dry = await migrateFromSnapshotObject(sampleMongo, { dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.expectedReconciliation.expectedStockSum, 18);

  const live = await migrateFromSnapshotObject(sampleMongo, { dryRun: false });
  assert.equal(live.migrated, true);
  assert.equal(live.reconciliation.stockSum, 18);
  assert.equal(live.reconciliation.custBal, 350);
  assert.equal(live.reconciliation.supBal, 4200);
  assert.equal(live.reconciliation.salesSum, 1700);

  const checkRow = await query('SELECT sku, stock_qty, purchase_price FROM product_variants WHERE legacy_mongo_id = $1', ['65f000000000000000000011']);
  assert.equal(checkRow.rows[0].sku, 'LK-001');
  assert.equal(checkRow.rows[0].stock_qty, 18);
});
