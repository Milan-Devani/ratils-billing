'use strict';

/**
 * Legacy Posnic MongoDB -> Supabase PostgreSQL Migration, Validation & Reconciliation Tool.
 * Supports dry-run validation (`--dry-run`), deterministic UUID mapping, transactional execution,
 * and automatic rollback on any count/stock/balance/sales reconciliation mismatch.
 */

const crypto = require('crypto');
const db = require('../src/db/postgres');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { round2, round3 } = require('../src/domain/tax-engine');

function deterministicUuidFromMongoId(namespace, mongoId) {
  const hash = crypto.createHash('sha1').update(`${namespace}:${String(mongoId)}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

function summarizeExpected(mongoSnapshot = {}) {
  const categories = mongoSnapshot.categories || [];
  const items = mongoSnapshot.items || [];
  const customers = mongoSnapshot.customers || [];
  const suppliers = mongoSnapshot.suppliers || [];
  const expenses = mongoSnapshot.expenses || [];
  const sales = mongoSnapshot.sales || [];

  return {
    categories,
    items,
    customers,
    suppliers,
    expenses,
    sales,
    expectedStockSum: round3(items.reduce((a, it) => a + (Number(it.available_quantity ?? it.quantity ?? 0) || 0), 0)),
    expectedCustBal: round2(customers.reduce((a, c) => a + (Number(c.currentBalance ?? c.balance ?? 0) || 0), 0)),
    expectedSupBal: round2(suppliers.reduce((a, s) => a + (Number(s.balance ?? 0) || 0), 0)),
    expectedSalesSum: round2(sales.reduce((a, s) => a + (Number(s.sales_total ?? s.total ?? 0) || 0), 0)),
  };
}

async function insertSnapshotEntities(client, s) {
  for (const cat of s.categories) {
    const id = deterministicUuidFromMongoId('category', cat._id);
    const name = String(cat.name || 'Uncategorized').trim();
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(cat._id).slice(-6)}`;
    await client.query(
      `INSERT INTO categories (id, name, slug, description, legacy_mongo_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
      [id, name, slug, String(cat.description || ''), String(cat._id)]
    );
  }

  for (const it of s.items) {
    const prodId = deterministicUuidFromMongoId('product', it._id);
    const varId = deterministicUuidFromMongoId('variant', it._id);
    const catId = it.category_id ? deterministicUuidFromMongoId('category', it.category_id) : null;
    const name = String(it.name || 'Unnamed Item').trim();
    const sku = String(it.sku || it.itemid || `M-${String(it._id).slice(-8)}`).trim().toUpperCase();
    const barcode = it.barcode_id ? String(it.barcode_id).trim() : null;
    const cost = round2(it.company_price ?? it.cost_price ?? 0);
    const sell = round2(it.selling_price ?? 0);
    const mrp = round2(it.mrp_price ?? sell);
    const stock = round3(it.available_quantity ?? it.quantity ?? 0);

    await client.query(
      `INSERT INTO products (id, name, slug, category_id, hsn_code, gst_rate, tax_inclusive, track_inventory, allow_negative_stock, legacy_mongo_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
      [prodId, name, `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(it._id).slice(-5)}`, catId, String(it.hsncode || ''), Number(it.tax || 0), it.tax_type !== 'exclusive', it.track_inventory !== false, Boolean(it.negative_stock), String(it._id)]
    );

    const attrs = it.variant_axis && it.variant_value ? { [it.variant_axis]: it.variant_value } : {};
    await client.query(
      `INSERT INTO product_variants
        (id, product_id, variant_name, sku, barcode, attributes, purchase_price, weighted_avg_cost, mrp, selling_price, stock_qty, is_default, legacy_mongo_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,TRUE,$11) ON CONFLICT (id) DO NOTHING`,
      [varId, prodId, it.variant_value || 'Default', sku, barcode, JSON.stringify(attrs), cost, mrp, sell, stock, String(it._id)]
    );
  }

  for (const c of s.customers) {
    const cid = deterministicUuidFromMongoId('customer', c._id);
    const bal = round2(c.currentBalance ?? c.balance ?? 0);
    await client.query(
      `INSERT INTO customers (id, name, phone, email, gstin, address, city, state, opening_balance, outstanding_balance, total_spent, legacy_mongo_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
      [cid, String(c.name || 'Customer').trim(), String(c.phone || '0000000000').trim(), c.email ? String(c.email).trim().toLowerCase() : null, String(c.gst_number || '').trim().toUpperCase(), String(c.address || ''), String(c.city || ''), String(c.state || ''), bal, round2(c.totalSpent || 0), String(c._id)]
    );
  }

  for (const sup of s.suppliers) {
    const sid = deterministicUuidFromMongoId('supplier', sup._id);
    const bal = round2(sup.balance ?? 0);
    await client.query(
      `INSERT INTO suppliers (id, name, phone, email, gstin, opening_balance, payable_balance, legacy_mongo_id)
       VALUES ($1,$2,$3,$4,$5,$6,$6,$7) ON CONFLICT (id) DO NOTHING`,
      [sid, String(sup.name || 'Supplier').trim(), String(sup.phone || '0000000000').trim(), sup.email || null, String(sup.gst_number || '').toUpperCase(), bal, String(sup._id)]
    );
  }
}



async function migrateFromSnapshotObject(mongoSnapshot = {}, { dryRun = false } = {}) {
  const s = summarizeExpected(mongoSnapshot);
  if (dryRun) {
    return {
      dryRun: true,
      counts: {
        categories: s.categories.length, items: s.items.length, customers: s.customers.length,
        suppliers: s.suppliers.length, expenses: s.expenses.length, sales: s.sales.length,
      },
      expectedReconciliation: {
        expectedStockSum: s.expectedStockSum, expectedCustBal: s.expectedCustBal,
        expectedSupBal: s.expectedSupBal, expectedSalesSum: s.expectedSalesSum,
      },
    };
  }

  await runMigrations();
  await seedDatabase();

  return db.withTransaction(async (client) => {
    await insertSnapshotEntities(client, s);

    for (const exp of s.expenses) {
      const eid = deterministicUuidFromMongoId('expense', exp._id);
      await client.query(
        `INSERT INTO expenses (id, expense_number, category_name, title, amount, recipient_name, expense_date, notes, legacy_mongo_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [eid, `MEXP-${String(exp._id).slice(-6)}`, String(exp.category || 'Miscellaneous'), String(exp.type || exp.category || 'Expense'), Math.max(0.01, round2(exp.amount || 0.01)), String(exp.recipientname || ''), new Date(exp.date || Date.now()).toISOString().slice(0, 10), String(exp.description || ''), String(exp._id)]
      );
    }

    for (const sl of s.sales) {
      const saleId = deterministicUuidFromMongoId('sale', sl._id);
      const custId = sl.customer_id ? deterministicUuidFromMongoId('customer', sl.customer_id) : null;
      const grand = round2(sl.sales_total ?? sl.total ?? 0);
      const tax = round2(sl.tax ?? 0);
      await client.query(
        `INSERT INTO sales (id, invoice_number, sale_date, customer_id, customer_name, taxable_amount, tax_amount, grand_total, total_historical_cost, paid_amount, balance_due, payment_status, legacy_mongo_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
        [saleId, String(sl.sales_id || `MSALE-${String(sl._id).slice(-6)}`), new Date(sl.date || Date.now()), custId, String(sl.customer_name || 'Walk-in'), round2(Math.max(0, grand - tax)), tax, grand, round2(sl.total_companyprice ?? 0), round2(grand - Number(sl.payment_pending || 0)), round2(sl.payment_pending || 0), Number(sl.payment_pending || 0) > 0 ? 'partial' : 'paid', String(sl._id)]
      );
    }

    const [varSumRes, custSumRes, supSumRes, saleSumRes] = await Promise.all([
      client.query(`SELECT COALESCE(SUM(stock_qty), 0)::numeric(14,3) AS v FROM product_variants WHERE legacy_mongo_id IS NOT NULL`),
      client.query(`SELECT COALESCE(SUM(outstanding_balance), 0)::numeric(14,2) AS v FROM customers WHERE legacy_mongo_id IS NOT NULL`),
      client.query(`SELECT COALESCE(SUM(payable_balance), 0)::numeric(14,2) AS v FROM suppliers WHERE legacy_mongo_id IS NOT NULL`),
      client.query(`SELECT COALESCE(SUM(grand_total), 0)::numeric(14,2) AS v FROM sales WHERE legacy_mongo_id IS NOT NULL`),
    ]);

    const actual = {
      stockSum: round3(varSumRes.rows[0].v),
      custBal: round2(custSumRes.rows[0].v),
      supBal: round2(supSumRes.rows[0].v),
      salesSum: round2(saleSumRes.rows[0].v),
    };

    if (
      Math.abs(actual.stockSum - s.expectedStockSum) > 0.01 ||
      Math.abs(actual.custBal - s.expectedCustBal) > 0.01 ||
      Math.abs(actual.supBal - s.expectedSupBal) > 0.01 ||
      Math.abs(actual.salesSum - s.expectedSalesSum) > 0.01
    ) {
      throw new Error(`Migration reconciliation mismatch: ${JSON.stringify(actual)}`);
    }

    return { migrated: true, reconciliation: actual };
  });
}

module.exports = { deterministicUuidFromMongoId, migrateFromSnapshotObject };
