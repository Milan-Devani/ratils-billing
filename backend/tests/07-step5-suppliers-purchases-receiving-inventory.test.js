'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.JWT_SECRET = 'test-jwt-secret-step5-procurement-789012';
process.env.APPROVAL_SECRET = 'test-approval-secret-step5-procurement-789012';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

describe('Step 5: Suppliers, Purchase Orders, Stock Receiving, Payments & Inventory', () => {
  let request;
  let ownerToken;
  let managerToken;
  let invToken;
  let cashierToken;
  let supplierId;
  let poId;
  let varA;
  let varB;

  before(async () => {
    await runMigrations();
    await seedDatabase({
      shopName: 'Step5 Procurement Shop',
      shopState: 'Maharashtra',
      shopStateCode: '27',
      ownerUsername: 'owner',
      ownerPassword: 'OwnerPassword123!',
    });
    request = supertest(createApp());

    ownerToken = (await request.post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' })).body.data.token;

    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'mgr5', full_name: 'Vikram Manager', password: 'MgrPassword123!', role_key: 'manager',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'inv5', full_name: 'Suresh Godown', password: 'InvPassword123!', role_key: 'inventory_staff',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'cash5', full_name: 'Neha Cashier', password: 'CashPassword123!', role_key: 'sales_staff',
    });

    managerToken = (await request.post('/api/v1/auth/login').send({ username: 'mgr5', password: 'MgrPassword123!' })).body.data.token;
    invToken = (await request.post('/api/v1/auth/login').send({ username: 'inv5', password: 'InvPassword123!' })).body.data.token;
    cashierToken = (await request.post('/api/v1/auth/login').send({ username: 'cash5', password: 'CashPassword123!' })).body.data.token;

    const prod = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Pure Mulmul Dupatta',
      product_type: 'variant',
      gst_rate: 5,
      variants: [
        { sku: 'DUP-WHT', attributes: { Color: 'White' }, purchase_price: 200, mrp: 499, selling_price: 399, stock_qty: 0, low_stock_threshold: 5 },
        { sku: 'DUP-PNK', attributes: { Color: 'Pink' }, purchase_price: 200, mrp: 499, selling_price: 399, stock_qty: 6, low_stock_threshold: 5 },
      ],
    });
    varA = prod.body.data.variants[0];
    varB = prod.body.data.variants[1];
  });

  after(async () => {
    await closeDb();
  });

  it('validates Supplier CRUD, GSTIN checks, RBAC redaction & PO -> Partial/Full Receiving', async () => {
    const badSup = await request.post('/api/v1/suppliers').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Invalid GST Vendor', phone: '9811122233', gstin: 'INVALID123',
    });
    assert.equal(badSup.status, 400);

    const cashSup = await request.get('/api/v1/suppliers').set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(cashSup.status, 403);

    const supRes = await request.post('/api/v1/suppliers').set('Authorization', `Bearer ${managerToken}`).send({
      name: 'Jaipur Textile House',
      contact_person: 'Mahesh Agarwal',
      phone: '9829011223',
      email: 'sales@jaipurtextile.in',
      gstin: '08AABCS1429B1Z5',
      address: 'Johari Bazaar',
      city: 'Jaipur',
      payment_terms: 'net_30',
      notes: 'Primary cotton wholesaler',
    });
    assert.equal(supRes.status, 201);
    supplierId = supRes.body.data.id;

    const invSupList = await request.get('/api/v1/suppliers').set('Authorization', `Bearer ${invToken}`);
    assert.equal(invSupList.status, 200);
    assert.equal(invSupList.body.data[0].payable_balance, undefined);

    const poRes = await request.post('/api/v1/purchases').set('Authorization', `Bearer ${managerToken}`).send({
      supplier_id: supplierId,
      status: 'ordered',
      receive_now: false,
      discount_amount: 50,
      freight_charges: 80,
      other_charges: 20,
      items: [{ variant_id: varA.id, quantity: 10, unit_cost: 200, gst_rate: 5 }],
    });
    assert.equal(poRes.status, 201);
    assert.equal(poRes.body.data.status, 'ordered');
    poId = poRes.body.data.id;

    const stockBefore = await request.get('/api/v1/inventory/stock?search=DUP-WHT').set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(Number(stockBefore.body.data[0].stock_qty), 0);
  });

  it('handles Partial/Full Receiving, Duplicate Guards, Supplier Payments & Overpayment Block', async () => {
    const poDetail = await request.get(`/api/v1/purchases/${poId}`).set('Authorization', `Bearer ${ownerToken}`);
    const pItemId = poDetail.body.data.items[0].id;

    const grn1 = await request.post(`/api/v1/purchases/${poId}/receive`).set('Authorization', `Bearer ${invToken}`).send({
      idempotency_key: 'grn-step5-partial-1',
      items: [{ purchase_item_id: pItemId, receive_qty: 4 }],
    });
    assert.equal(grn1.status, 200);
    assert.equal(grn1.body.data.purchase.status, 'partially_received');

    const grn1Dup = await request.post(`/api/v1/purchases/${poId}/receive`).set('Authorization', `Bearer ${invToken}`).send({
      idempotency_key: 'grn-step5-partial-1',
      items: [{ purchase_item_id: pItemId, receive_qty: 4 }],
    });
    assert.equal(grn1Dup.body.data.idempotentReplay, true);

    const overRec = await request.post(`/api/v1/purchases/${poId}/receive`).set('Authorization', `Bearer ${invToken}`).send({
      items: [{ purchase_item_id: pItemId, receive_qty: 7 }],
    });
    assert.equal(overRec.status, 409);

    const grn2 = await request.post(`/api/v1/purchases/${poId}/receive`).set('Authorization', `Bearer ${invToken}`).send({
      supplier_invoice_number: 'JTH-INV-501',
      items: [{ purchase_item_id: pItemId, receive_qty: 6 }],
    });
    assert.equal(grn2.status, 200);
    assert.equal(grn2.body.data.purchase.status, 'received');
    const totalDue = Number(grn2.body.data.purchase.balance_due);
    assert.ok(totalDue > 0);

    const dupInv = await request.post('/api/v1/purchases').set('Authorization', `Bearer ${managerToken}`).send({
      supplier_id: supplierId, supplier_invoice_number: 'jth-inv-501',
      items: [{ variant_id: varA.id, quantity: 1, unit_cost: 200, gst_rate: 5 }],
    });
    assert.equal(dupInv.status, 409);

    const invPay = await request.post(`/api/v1/purchases/${poId}/payments`).set('Authorization', `Bearer ${invToken}`).send({
      amount: 500, payment_method: 'upi',
    });
    assert.equal(invPay.status, 403);

    const overPay = await request.post(`/api/v1/purchases/${poId}/payments`).set('Authorization', `Bearer ${managerToken}`).send({
      amount: totalDue + 100, payment_method: 'upi',
    });
    assert.equal(overPay.status, 400);

    const pay1 = await request.post(`/api/v1/purchases/${poId}/payments`).set('Authorization', `Bearer ${managerToken}`).send({
      amount: 800, payment_method: 'upi', reference: 'UTR-9001', notes: 'Part 1', idempotency_key: 'pay-step5-1',
    });
    assert.equal(pay1.status, 200);
    assert.equal(pay1.body.data.purchase.payment_status, 'partial');

    const pay1Dup = await request.post(`/api/v1/purchases/${poId}/payments`).set('Authorization', `Bearer ${managerToken}`).send({
      amount: 800, payment_method: 'upi', idempotency_key: 'pay-step5-1',
    });
    assert.equal(pay1Dup.body.data.idempotentReplay, true);

    const pay2 = await request.post(`/api/v1/purchases/${poId}/payments`).set('Authorization', `Bearer ${managerToken}`).send({
      amount: totalDue - 800, payment_method: 'bank_transfer', reference: 'NEFT-9002',
    });
    assert.equal(pay2.status, 200);
    assert.equal(pay2.body.data.purchase.payment_status, 'paid');
    assert.equal(Number(pay2.body.data.supplier_payable_balance), 0);
  });

  it('verifies Supplier Statement, Printable GRN, Stock Adjustment Rollback & Low-Stock Report', async () => {
    const supDet = await request.get(`/api/v1/suppliers/${supplierId}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(supDet.body.data.supplied_products.length, 1);
    assert.equal(Number(supDet.body.data.supplied_products[0].total_received_qty), 10);

    const prn = await request.get(`/api/v1/purchases/${poId}/print`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(prn.status, 200);
    assert.ok(prn.text.includes('JTH-INV-501'));

    // Multi-line stock adjustment where line 2 exceeds stock -> ENTIRE TX ROLLS BACK!
    const failedAdj = await request.post('/api/v1/inventory/adjustments').set('Authorization', `Bearer ${invToken}`).send({
      adjustment_type: 'loss',
      reason: 'Shelf shrinkage audit',
      items: [
        { variant_id: varA.id, quantity: 2 },
        { variant_id: varB.id, quantity: 20 },
      ],
    });
    assert.equal(failedAdj.status, 409);

    const varACheck = await request.get('/api/v1/inventory/stock?search=DUP-WHT').set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(Number(varACheck.body.data[0].stock_qty), 10);

    const okAdj = await request.post('/api/v1/inventory/adjustments').set('Authorization', `Bearer ${invToken}`).send({
      adjustment_type: 'loss',
      reason: 'Missing piece during recount',
      items: [{ variant_id: varB.id, quantity: 2 }],
    });
    assert.equal(okAdj.status, 201);

    const invSum = await request.get('/api/v1/inventory/summary').set('Authorization', `Bearer ${ownerToken}`);
    assert.ok(invSum.body.data.low_stock_count >= 1);
    assert.ok(invSum.body.data.category_valuation.length >= 1);
  });
});
