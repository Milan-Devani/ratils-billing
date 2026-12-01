'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SEED_OWNER_USERNAME = 'owner';
process.env.SEED_OWNER_PASSWORD = 'OwnerPassword123!';
process.env.SEED_OWNER_PIN = '5678';

const crypto = require('crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

let app;
let ownerToken;
let managerToken;

test.before(async () => {
  await runMigrations();
  await seedDatabase();
  app = createApp();

  const login = await request(app).post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' });
  ownerToken = login.body.data.token;

  await request(app)
    .post('/api/v1/staff')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ username: 'mgr2', full_name: 'Floor Manager', password: 'ManagerPassword123!', role_key: 'manager' });
  const mLogin = await request(app).post('/api/v1/auth/login').send({ username: 'mgr2', password: 'ManagerPassword123!' });
  managerToken = mLogin.body.data.token;
});

test.after(async () => {
  await closeDb();
});

test('Health check, Bulk Product Import/Export, Invoice Payment Settlement & Invoice Cancellation', async () => {
  const health = await request(app).get('/api/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.database.connected, true);

  const badImport = await request(app)
    .post('/api/v1/products/import')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({
      rows: [
        { name: 'Item A', sku: 'IMP-01', selling_price: 100 },
        { name: 'Item B', sku: 'IMP-01', selling_price: 200 },
      ],
    });
  assert.equal(badImport.status, 400);

  const goodImport = await request(app)
    .post('/api/v1/products/import')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({
      rows: [
        { name: 'Basmati Rice 5kg', category_name: 'Grocery', sku: 'RICE-5KG', purchase_price: 420, mrp: 580, selling_price: 525, gst_rate: 5, stock_qty: 20 },
        { name: 'Matte Lipstick Ruby', category_name: 'Cosmetics', sku: 'LIP-RUBY', purchase_price: 180, mrp: 399, selling_price: 354, gst_rate: 18, stock_qty: 12 },
      ],
    });
  assert.equal(goodImport.status, 201);
  assert.equal(goodImport.body.data.importedCount, 2);
  const riceVariantId = goodImport.body.data.items[0].variants[0].id;

  const expXlsx = await request(app).get('/api/v1/products/export').set('Authorization', `Bearer ${managerToken}`);
  assert.equal(expXlsx.status, 200);

  const cust = await request(app)
    .post('/api/v1/customers')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Meena Provision', phone: '9860012345' });
  const custId = cust.body.data.id;

  const creditSale = await request(app)
    .post('/api/v1/sales')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ customer_id: custId, items: [{ variant_id: riceVariantId, quantity: 4 }], paid_amount: 0, payment_method: 'credit' });
  assert.equal(creditSale.status, 201);
  assert.equal(creditSale.body.data.balance_due, 2100);
  const saleId = creditSale.body.data.id;

  const pay1 = await request(app)
    .post(`/api/v1/sales/${saleId}/payments`)
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ amount: 1000, payment_method: 'upi', idempotency_key: 'settle-001' });
  assert.equal(pay1.status, 200);
  assert.equal(pay1.body.data.balance_due, 1100);

  const pay1Replay = await request(app)
    .post(`/api/v1/sales/${saleId}/payments`)
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ amount: 1000, payment_method: 'upi', idempotency_key: 'settle-001' });
  assert.equal(pay1Replay.status, 200);
  assert.equal(pay1Replay.body.data.balance_due, 1100);

  const cancelRes = await request(app)
    .post(`/api/v1/sales/${saleId}/cancel`)
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ reason: 'Order cancelled before dispatch' });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.data.status, 'cancelled');

  const checkLookup = await request(app).get('/api/v1/barcodes/lookup?code=RICE-5KG').set('Authorization', `Bearer ${managerToken}`);
  assert.equal(checkLookup.body.data.stock_qty, 20);
});

test('Below-cost block policy, Purchase Return debit note & Meta WhatsApp HMAC Webhook verification', async () => {
  const updSet = await request(app)
    .put('/api/v1/settings')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ below_cost_policy: 'block', min_margin_percent: 10 });
  assert.equal(updSet.status, 200);

  const lookup = await request(app).get('/api/v1/barcodes/lookup?code=LIP-RUBY').set('Authorization', `Bearer ${managerToken}`);
  const lipVariantId = lookup.body.data.id;

  const belowCostSale = await request(app)
    .post('/api/v1/sales')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ items: [{ variant_id: lipVariantId, quantity: 1, unit_price: 150 }] });
  assert.equal(belowCostSale.status, 403);
  assert.equal(belowCostSale.body.error.code, 'BELOW_COST_BLOCKED');

  const sup = await request(app)
    .post('/api/v1/suppliers')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Beauty Wholesale Hub', phone: '9820099887', state: 'Maharashtra' });
  const pur = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({
      supplier_id: sup.body.data.id,
      supplier_invoice_number: 'BWH-101',
      paid_amount: 0,
      items: [{ variant_id: lipVariantId, quantity: 5, unit_cost: 180, gst_rate: 18 }],
    });
  assert.equal(pur.status, 201);
  const purDetail = await request(app).get(`/api/v1/purchases/${pur.body.data.id}`).set('Authorization', `Bearer ${managerToken}`);
  const pItemId = purDetail.body.data.items[0].id;

  const pRet = await request(app)
    .post(`/api/v1/purchases/${pur.body.data.id}/returns`)
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ reason: '2 damaged boxes', items: [{ purchase_item_id: pItemId, quantity: 2 }] });
  assert.equal(pRet.status, 201);

  await request(app)
    .put('/api/v1/settings/whatsapp')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ webhook_verify_token: 'my-verify-tok', app_secret: 'meta-webhook-secret-key', phone_number_id: '1234567890' });

  const challengeOk = await request(app).get('/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=my-verify-tok&hub.challenge=987654');
  assert.equal(challengeOk.status, 200);
  assert.equal(challengeOk.text, '987654');

  const webhookPayload = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.test1', status: 'delivered' }] } }] }] });
  const badSig = await request(app)
    .post('/api/v1/webhooks/whatsapp')
    .set('Content-Type', 'application/json')
    .set('x-hub-signature-256', 'sha256=invalid')
    .send(webhookPayload);
  assert.equal(badSig.status, 400);

  const validSig = 'sha256=' + crypto.createHmac('sha256', 'meta-webhook-secret-key').update(webhookPayload).digest('hex');
  const okSig = await request(app)
    .post('/api/v1/webhooks/whatsapp')
    .set('Content-Type', 'application/json')
    .set('x-hub-signature-256', validSig)
    .send(webhookPayload);
  assert.equal(okSig.status, 200);
});

