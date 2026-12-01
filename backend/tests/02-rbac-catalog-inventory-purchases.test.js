'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.SEED_OWNER_USERNAME = 'owner';
process.env.SEED_OWNER_PASSWORD = 'OwnerPassword123!';
process.env.SEED_OWNER_PIN = '4321';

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
let staffToken;
let clothingCatId;
let shirtProductId;
let shirtVariantId;
let supplierId;

test.before(async () => {
  await runMigrations();
  await seedDatabase();
  app = createApp();
});

test.after(async () => {
  await closeDb();
});

test('Authentication, Staff creation, RBAC boundaries & Financial cost-field stripping', async () => {
  const unauth = await request(app).get('/api/v1/products');
  assert.equal(unauth.status, 401);

  const ownerLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'owner', password: 'OwnerPassword123!' });
  assert.equal(ownerLogin.status, 200);
  ownerToken = ownerLogin.body.data.token;

  const mgrRes = await request(app)
    .post('/api/v1/staff')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ username: 'manager1', full_name: 'Store Manager', password: 'ManagerPassword123!', role_key: 'manager', manager_pin: '9988' });
  assert.equal(mgrRes.status, 201);

  const stfRes = await request(app)
    .post('/api/v1/staff')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ username: 'cashier1', full_name: 'Counter Staff', password: 'CashierPassword123!', role_key: 'sales_staff' });
  assert.equal(stfRes.status, 201);

  const mgrLogin = await request(app).post('/api/v1/auth/login').send({ username: 'manager1', password: 'ManagerPassword123!' });
  managerToken = mgrLogin.body.data.token;

  const stfLogin = await request(app).post('/api/v1/auth/login').send({ username: 'cashier1', password: 'CashierPassword123!' });
  staffToken = stfLogin.body.data.token;

  const staffBlockedStaff = await request(app).get('/api/v1/staff').set('Authorization', `Bearer ${staffToken}`);
  assert.equal(staffBlockedStaff.status, 403);

  const staffBlockedDash = await request(app).get('/api/v1/dashboard').set('Authorization', `Bearer ${staffToken}`);
  assert.equal(staffBlockedDash.status, 403);

  const mgrBlockedBackup = await request(app).post('/api/v1/backups/export').set('Authorization', `Bearer ${managerToken}`);
  assert.equal(mgrBlockedBackup.status, 403);
});

test('Categories, Multi-Attribute Products/Variants, Duplicate SKU/Barcode rejection & Cost masking', async () => {
  const catRes = await request(app)
    .post('/api/v1/categories')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Menswear', default_gst_rate: 5 });
  assert.equal(catRes.status, 201);
  clothingCatId = catRes.body.data.id;

  const prodRes = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({
      name: 'Oxford Cotton Shirt',
      category_id: clothingCatId,
      brand: 'Vastra',
      hsn_code: '6205',
      gst_rate: 5,
      tax_inclusive: true,
      unit_code: 'pcs',
      variants: [
        { sku: 'OXF-M-NVY', barcode: '8900001112226', attributes: { Size: 'M', Color: 'Navy' }, purchase_price: 400, mrp: 999, selling_price: 840, stock_qty: 10 },
        { sku: 'OXF-L-NVY', auto_generate_barcode: true, attributes: { Size: 'L', Color: 'Navy' }, purchase_price: 420, mrp: 999, selling_price: 840, stock_qty: 5 },
      ],
    });
  assert.equal(prodRes.status, 201);
  assert.equal(prodRes.body.data.variants.length, 2);
  shirtProductId = prodRes.body.data.id;
  shirtVariantId = prodRes.body.data.variants[0].id;
  assert.equal(prodRes.body.data.variants[0].purchase_price, 400);

  const dupSku = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Dup SKU Item', variants: [{ sku: 'OXF-M-NVY', selling_price: 500 }] });
  assert.equal(dupSku.status, 409);
  assert.equal(dupSku.body.error.code, 'DUPLICATE_SKU');

  const dupBar = await request(app)
    .post('/api/v1/products')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Dup Barcode Item', variants: [{ sku: 'UNIQ-SKU-9', barcode: '8900001112226', selling_price: 500 }] });
  assert.equal(dupBar.status, 409);
  assert.equal(dupBar.body.error.code, 'DUPLICATE_BARCODE');

  const lookup = await request(app)
    .get('/api/v1/barcodes/lookup?code=8900001112226')
    .set('Authorization', `Bearer ${staffToken}`);
  assert.equal(lookup.status, 200);
  assert.equal(lookup.body.data.sku, 'OXF-M-NVY');
  assert.equal(lookup.body.data.purchase_price, undefined);
  assert.equal(lookup.body.data.weighted_avg_cost, undefined);
});

test('Suppliers, Purchases (Weighted-Average Cost + Stock Ledger), Returns & Negative-Stock Guard', async () => {
  const supRes = await request(app)
    .post('/api/v1/suppliers')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ name: 'Bhiwandi Looms', phone: '9823456789', city: 'Bhiwandi', state: 'Maharashtra' });
  assert.equal(supRes.status, 201);
  supplierId = supRes.body.data.id;

  const purRes = await request(app)
    .post('/api/v1/purchases')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({
      supplier_id: supplierId,
      supplier_invoice_number: 'BL-2026-77',
      paid_amount: 2000,
      payment_method: 'bank_transfer',
      items: [{ variant_id: shirtVariantId, quantity: 10, unit_cost: 500, gst_rate: 5 }],
    });
  assert.equal(purRes.status, 201);

  const checkProd = await request(app).get(`/api/v1/products/${shirtProductId}`).set('Authorization', `Bearer ${ownerToken}`);
  const mVariant = checkProd.body.data.variants.find((v) => v.id === shirtVariantId);
  assert.equal(mVariant.stock_qty, 20);
  assert.equal(mVariant.weighted_avg_cost, 450);

  const dmgRes = await request(app)
    .post('/api/v1/inventory/adjustments')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ adjustment_type: 'damage', reason: 'Water stain on rack', items: [{ variant_id: shirtVariantId, quantity: 2 }] });
  assert.equal(dmgRes.status, 201);

  const negBlock = await request(app)
    .post('/api/v1/inventory/adjustments')
    .set('Authorization', `Bearer ${managerToken}`)
    .send({ adjustment_type: 'manual_deduct', reason: 'Too much', items: [{ variant_id: shirtVariantId, quantity: 50 }] });
  assert.equal(negBlock.status, 409);
  assert.equal(negBlock.body.error.code, 'NEGATIVE_STOCK_BLOCKED');

  const moves = await request(app).get(`/api/v1/inventory/movements?variant_id=${shirtVariantId}`).set('Authorization', `Bearer ${managerToken}`);
  assert.equal(moves.status, 200);
  assert.equal(moves.body.data.length, 3);
});

