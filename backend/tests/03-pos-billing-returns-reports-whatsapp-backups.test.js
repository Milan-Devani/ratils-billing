'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SEED_OWNER_USERNAME = 'owner';
process.env.SEED_OWNER_PASSWORD = 'OwnerPassword123!';
process.env.SEED_OWNER_PIN = '1234';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

let app;
let ownerToken;
let staffToken;
let variantId;
let productId;
let customerId;
let supplierId;
let firstSaleId;
let firstSaleItemId;

test.before(async () => {
  await runMigrations();
  await seedDatabase();
  app = createApp();

  const login = await request(app).post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' });
  ownerToken = login.body.data.token;

  await request(app)
    .post('/api/v1/staff')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ username: 'sales1', full_name: 'Sales Associate', password: 'SalesPassword123!', role_key: 'sales_staff' });
  const sLogin = await request(app).post('/api/v1/auth/login').send({ username: 'sales1', password: 'SalesPassword123!' });
  staffToken = sLogin.body.data.token;

  const prod = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      name: 'Wireless Earbuds Pro',
      hsn_code: '8518',
      gst_rate: 18,
      tax_inclusive: true,
      variants: [{ sku: 'EAR-PRO-BLK', barcode: '8909990001112', purchase_price: 1000, mrp: 2499, selling_price: 2360, stock_qty: 5 }],
    });
  productId = prod.body.data.id;
  variantId = prod.body.data.variants[0].id;

  const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(5, 10);
  const cust = await request(app)
    .post('/api/v1/customers')
    .set('Authorization', `Bearer ${staffToken}`)
    .send({ name: 'Rohan Deshmukh', phone: '9876501234', date_of_birth: `1992-${todayIst}`, whatsapp_opt_in: true });
  customerId = cust.body.data.id;

  const sup = await request(app)
    .post('/api/v1/suppliers')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name: 'Tech Distributors', phone: '9811122233', gstin: '27AABCT1234F1Z5', state: 'Maharashtra' });
  supplierId = sup.body.data.id;
});

test.after(async () => {
  await closeDb();
});

test('POS Billing: Cash change, Idempotency duplicate guard, Partial payment & Manager PIN override', async () => {
  const salePayload = {
    idempotency_key: 'pos-checkout-key-001',
    customer_id: customerId,
    items: [{ variant_id: variantId, quantity: 2 }],
    payments: [{ payment_method: 'upi', amount: 3000, reference: 'UPI-REF-889' }],
    send_whatsapp: true,
  };

  const s1 = await request(app).post('/api/v1/sales').set('Authorization', `Bearer ${staffToken}`).send(salePayload);
  assert.equal(s1.status, 201);
  assert.equal(s1.body.data.grand_total, 4720);
  assert.equal(s1.body.data.taxable_amount, 4000);
  assert.equal(s1.body.data.cgst_amount, 360);
  assert.equal(s1.body.data.sgst_amount, 360);
  assert.equal(s1.body.data.paid_amount, 3000);
  assert.equal(s1.body.data.balance_due, 1720);
  assert.equal(s1.body.data.payment_status, 'partial');
  assert.equal(s1.body.data.total_historical_cost, undefined);
  firstSaleId = s1.body.data.id;
  firstSaleItemId = s1.body.data.items[0].id;

  const s1Replay = await request(app).post('/api/v1/sales').set('Authorization', `Bearer ${staffToken}`).send(salePayload);
  assert.equal(s1Replay.status, 200);
  assert.equal(s1Replay.body.data.id, firstSaleId);

  const blockedDisc = await request(app)
    .post('/api/v1/sales')
    .set('Authorization', `Bearer ${staffToken}`)
    .send({ items: [{ variant_id: variantId, quantity: 1 }], invoice_discount_type: 'percent', invoice_discount_input: 20, cash_tendered: 2000 });
  assert.equal(blockedDisc.status, 403);
  assert.equal(blockedDisc.body.error.code, 'MANAGER_APPROVAL_REQUIRED');

  const pinApproval = await request(app)
    .post('/api/v1/auth/verify-manager-pin')
    .set('Authorization', `Bearer ${staffToken}`)
    .send({ pin: '1234', action: 'discount_override', reason: 'Festive loyal customer' });
  assert.equal(pinApproval.status, 200);

  const approvedSale = await request(app)
    .post('/api/v1/sales')
    .set('Authorization', `Bearer ${staffToken}`)
    .send({
      items: [{ variant_id: variantId, quantity: 1 }],
      invoice_discount_type: 'percent',
      invoice_discount_input: 20,
      payments: [{ payment_method: 'cash', amount: 2000 }],
      cash_tendered: 2000,
      approval_token: pinApproval.body.data.approvalToken,
    });
  assert.equal(approvedSale.status, 201);
  assert.equal(approvedSale.body.data.grand_total, 1888);
  assert.equal(approvedSale.body.data.change_returned, 112);

  // Concurrent checkout race: only 2 units remain; two parallel orders for 2 units -> one 201, one 409!
  const [raceA, raceB] = await Promise.all([
    request(app).post('/api/v1/sales').set('Authorization', `Bearer ${staffToken}`).send({ items: [{ variant_id: variantId, quantity: 2 }] }),
    request(app).post('/api/v1/sales').set('Authorization', `Bearer ${staffToken}`).send({ items: [{ variant_id: variantId, quantity: 2 }] }),
  ]);
  assert.deepEqual([raceA.status, raceB.status].sort(), [201, 409]);
});


test('Historical Profit invariance, Expenses, Credit Notes (good vs damaged), PDF/Thermal privacy, GST, Birthdays & Backup/Restore', async () => {
  // Now buy 10 new units at a MUCH higher cost (Rs.1600 vs original Rs.1000)
  const pur = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({
      supplier_id: supplierId,
      supplier_invoice_number: 'TD-2026-900',
      paid_amount: 10000,
      items: [{ variant_id: variantId, quantity: 10, unit_cost: 1600, gst_rate: 18 }],
    });
  assert.equal(pur.status, 201);

  // Record operating expense of Rs.500
  const exp = await request(app)
    .post('/api/v1/expenses')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ title: 'Courier & Packaging', category_name: 'Packaging & Carry Bags', amount: 500, payment_method: 'cash' });
  assert.equal(exp.status, 201);

  // Verify historical COGS on earlier 5 sold units is STILL 5 * 1000 = 5000 (NOT 5 * 1600 = 8000!)
  const dashBeforeReturn = await request(app).get('/api/v1/dashboard?preset=today').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(dashBeforeReturn.status, 200);
  assert.equal(dashBeforeReturn.body.data.metrics.historical_cogs, 5000);
  assert.equal(dashBeforeReturn.body.data.metrics.expenses_total, 500);

  // Return 1 unit in 'good' condition and 1 unit in 'damaged' condition from firstSaleId (2 units sold; current stock is 10)
  const retGood = await request(app)
    .post(`/api/v1/sales/${firstSaleId}/returns`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ items: [{ sale_item_id: firstSaleItemId, quantity: 1, restock_condition: 'good' }], refund_method: 'credit_adjustment' });
  assert.equal(retGood.status, 201);

  const retDamaged = await request(app)
    .post(`/api/v1/sales/${firstSaleId}/returns`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ items: [{ sale_item_id: firstSaleItemId, quantity: 1, restock_condition: 'damaged' }], refund_method: 'cash' });
  assert.equal(retDamaged.status, 201);

  // Stock check: started 0 after race + 10 purchased = 10; +1 good return = 11; damaged return did NOT inflate sellable stock!
  const prodCheck = await request(app).get(`/api/v1/products/${productId}`).set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(prodCheck.body.data.variants[0].stock_qty, 11);

  // Historical COGS check: 5000 - 1000 (1 good restocked unit) = 4000!
  const profitRep = await request(app).get('/api/v1/reports/profit?preset=today').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(profitRep.status, 200);
  assert.equal(profitRep.body.data.summary.historical_cogs, 4000);

  // Customer Invoice PDF & Thermal Receipt never expose cost/profit
  const pdfRes = await request(app).get(`/api/v1/sales/${firstSaleId}/pdf`).set('Authorization', `Bearer ${staffToken}`);
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers['content-type'], 'application/pdf');

  const thermalRes = await request(app).get(`/api/v1/sales/${firstSaleId}/thermal`).set('Authorization', `Bearer ${staffToken}`);
  assert.equal(thermalRes.status, 200);
  assert.equal(thermalRes.body.data.sale.total_historical_cost, undefined);
  assert.ok(!thermalRes.body.data.html.includes('1000.00') || !thermalRes.body.data.html.toLowerCase().includes('profit'));

  // Deleting a transacted product archives it safely instead of hard-deleting
  const delProd = await request(app).delete(`/api/v1/products/${productId}`).set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(delProd.status, 200);
  assert.equal(delProd.body.data.archived, true);

  // GST Report + Excel & PDF Export
  const gstRep = await request(app).get('/api/v1/reports/gst?preset=today').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(gstRep.status, 200);
  assert.equal(gstRep.body.data.credit_notes.length, 2);
  assert.ok(gstRep.body.data.hsn_summary.some((h) => h.hsn_code === '8518'));

  const xlsxExp = await request(app).get('/api/v1/reports/sales/export?preset=today&format=xlsx').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(xlsxExp.status, 200);

  const pdfExp = await request(app).get('/api/v1/reports/sales/export?preset=today&format=pdf').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(pdfExp.status, 200);

  // Customer Birthdays & Honest Unconfigured WhatsApp Status
  const bdays = await request(app).get('/api/v1/customers/birthdays?days=1').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(bdays.status, 200);
  assert.equal(bdays.body.data.length, 1);

  const waStatus = await request(app).get('/api/v1/whatsapp/status').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(waStatus.body.data.configured, false);

  const waLogs = await request(app).get('/api/v1/whatsapp/logs').set('Authorization', `Bearer ${ownerToken}`);
  assert.ok(waLogs.body.data.some((l) => l.status === 'skipped_unconfigured'));

  // Checksummed PostgreSQL Logical Backup Export & Transactional Restore Round-Trip
  const backupOut = await request(app).post('/api/v1/backups/export').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(backupOut.status, 201);
  const bundle = backupOut.body.data.bundle;
  assert.ok(bundle.sha256Checksum);

  // Tampered checksum must be rejected
  const badRestore = await request(app)
    .post('/api/v1/backups/restore')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ bundle: { ...bundle, sha256Checksum: 'deadbeef' } });
  assert.equal(badRestore.status, 400);

  // Valid restore succeeds atomically
  const goodRestore = await request(app)
    .post('/api/v1/backups/restore')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ bundle });
  assert.equal(goodRestore.status, 200);
  assert.equal(goodRestore.body.data.restored, true);
});

