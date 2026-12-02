'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.JWT_SECRET = 'test-jwt-secret-step7-customers-history-112233';
process.env.APPROVAL_SECRET = 'test-approval-secret-step7-customers-history-112233';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

describe('Step 7: Customer Management, Purchase History, Khata, CSV Import/Export & RBAC', () => {
  let request;
  let ownerToken;
  let managerToken;
  let cashierToken;
  let invToken;
  let variantA;
  let retailCustomer;
  let businessCustomer;

  before(async () => {
    await runMigrations();
    await seedDatabase({
      shopName: 'Step7 Bazaar POS',
      shopState: 'Maharashtra',
      shopStateCode: '27',
      ownerUsername: 'owner',
      ownerPassword: 'OwnerPassword123!',
      ownerPin: '1234',
    });
    request = supertest(createApp());

    ownerToken = (await request.post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' })).body.data.token;

    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'mgr7', full_name: 'Nandini Manager', password: 'MgrPassword123!', role_key: 'manager', manager_pin: '5678',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'cash7', full_name: 'Arjun Cashier', password: 'CashPassword123!', role_key: 'sales_staff',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'inv7', full_name: 'Harish Godown', password: 'InvPassword123!', role_key: 'inventory_staff',
    });

    managerToken = (await request.post('/api/v1/auth/login').send({ username: 'mgr7', password: 'MgrPassword123!' })).body.data.token;
    cashierToken = (await request.post('/api/v1/auth/login').send({ username: 'cash7', password: 'CashPassword123!' })).body.data.token;
    invToken = (await request.post('/api/v1/auth/login').send({ username: 'inv7', password: 'InvPassword123!' })).body.data.token;

    const prod = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Paithani Silk Saree',
      gst_rate: 5,
      tax_inclusive: true,
      variants: [{ sku: 'PAI-SLK-01', purchase_price: 2500, mrp: 5500, selling_price: 4200, stock_qty: 25 }],
    });
    variantA = prod.body.data.variants[0];
  });

  after(async () => {
    await closeDb();
  });

  it('1. validates Customer CRUD, optional email/DOB, duplicate detection, search/sort/pagination & deactivation', async () => {
    const c1 = await request.post('/api/v1/customers').set('Authorization', `Bearer ${cashierToken}`).send({
      name: 'Kavita Sawant',
      phone: '+91 98201 55667',
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.phone, '9820155667');
    assert.equal(c1.body.data.email, null);
    assert.equal(c1.body.data.date_of_birth, null);
    retailCustomer = c1.body.data;

    const dupPhone = await request.post('/api/v1/customers').set('Authorization', `Bearer ${cashierToken}`).send({
      name: 'Kavita Duplicate',
      phone: '98201-55667',
    });
    assert.equal(dupPhone.status, 409);
    assert.equal(dupPhone.body.error.code, 'DUPLICATE_CUSTOMER');

    assert.equal((await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Bad Phone', phone: '12345' })).status, 400);
    assert.equal((await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Bad Email', phone: '9820199991', email: 'not-an-email' })).status, 400);
    assert.equal((await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Future DOB', phone: '9820199992', date_of_birth: '2099-01-01' })).status, 400);
    assert.equal((await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Bad GST', phone: '9820199993', gstin: 'INVALIDGST123' })).status, 400);

    const c2 = await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Rohit Mehta',
      phone: '9825011229',
      email: 'rohit@mehtafabrics.in',
      date_of_birth: '1988-05-19',
      company_name: 'Mehta Fabrics LLP',
      gstin: '24AABCS1429B1Z1',
      address: '44 Ring Road',
      city: 'Surat',
      state: 'Gujarat',
      notes: 'Requires B2B tax invoice',
    });
    assert.equal(c2.status, 201);
    businessCustomer = c2.body.data;

    const listBiz = await request.get('/api/v1/customers?customer_type=business&sort=name_asc&page=1&limit=10').set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(listBiz.status, 200);
    assert.equal(listBiz.body.data.length, 1);
    assert.equal(listBiz.body.data[0].company_name, 'Mehta Fabrics LLP');

    const deact = await request.patch(`/api/v1/customers/${retailCustomer.id}/status`).set('Authorization', `Bearer ${managerToken}`).send({ status: 'inactive' });
    assert.equal(deact.status, 200);

    const blockedSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      customer_id: retailCustomer.id,
      items: [{ variant_id: variantA.id, quantity: 1 }],
    });
    assert.equal(blockedSale.status, 409);
    assert.equal(blockedSale.body.error.code, 'CUSTOMER_INACTIVE');

    await request.patch(`/api/v1/customers/${retailCustomer.id}/status`).set('Authorization', `Bearer ${managerToken}`).send({ status: 'active' });
  });

  it('2. links POS sales to customers, allows walk-in sales, and preserves historical invoice snapshots after customer edits', async () => {
    const walkIn = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      payment_method: 'cash',
      items: [{ variant_id: variantA.id, quantity: 1 }],
    });
    assert.equal(walkIn.status, 201);
    assert.equal(walkIn.body.data.customer_id, null);
    assert.equal(walkIn.body.data.customer_name, 'Walk-in Customer');

    const custSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      customer_id: businessCustomer.id,
      payment_method: 'upi',
      paid_amount: 3000,
      items: [{ variant_id: variantA.id, quantity: 2 }],
    });
    assert.equal(custSale.status, 201);
    assert.equal(custSale.body.data.customer_name, 'Rohit Mehta');
    assert.equal(custSale.body.data.customer_phone, '9825011229');

    const updCust = await request.put(`/api/v1/customers/${businessCustomer.id}`).set('Authorization', `Bearer ${managerToken}`).send({
      name: 'Rohit K. Mehta (Updated)',
      phone: '9825099001',
      address: '99 New Textile Tower',
      company_name: 'Mehta Fabrics LLP',
      gstin: '24AABCS1429B1Z1',
    });
    assert.equal(updCust.status, 200);

    const savedInvoice = await request.get(`/api/v1/sales/${custSale.body.data.id}`).set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(savedInvoice.status, 200);
    assert.equal(savedInvoice.body.data.customer_name, 'Rohit Mehta');
    assert.equal(savedInvoice.body.data.customer_phone, '9825011229');
    assert.equal(savedInvoice.body.data.customer_address, '44 Ring Road');
  });

  it('3. shows accurate Purchase History (items, returns, payment status), Khata settlements & authorized adjustments', async () => {
    const det1 = await request.get(`/api/v1/customers/${businessCustomer.id}`).set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(det1.status, 200);
    assert.equal(det1.body.data.purchase_history.length, 1);
    const saleId = det1.body.data.purchase_history[0].id;
    assert.match(det1.body.data.purchase_history[0].items_summary, /Paithani Silk Saree/);

    const saleDetail = await request.get(`/api/v1/sales/${saleId}`).set('Authorization', `Bearer ${managerToken}`);
    const retRes = await request.post(`/api/v1/sales/${saleId}/returns`).set('Authorization', `Bearer ${managerToken}`).send({
      refund_method: 'credit_adjustment',
      items: [{ sale_item_id: saleDetail.body.data.items[0].id, quantity: 1, restock_condition: 'good', restock: true }],
    });
    assert.equal(retRes.status, 201);

    const hist = await request.get(`/api/v1/customers/${businessCustomer.id}/history`).set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(hist.status, 200);
    assert.equal(hist.body.data[0].status, 'partial_return');
    assert.equal(Number(hist.body.data[0].returned_total), 4200);

    const overPay = await request.post(`/api/v1/customers/${businessCustomer.id}/payments`).set('Authorization', `Bearer ${cashierToken}`).send({ amount: 2500 });
    assert.equal(overPay.status, 400);
    assert.equal(overPay.body.error.code, 'OVERPAYMENT_NOT_ALLOWED');

    const payOk = await request.post(`/api/v1/customers/${businessCustomer.id}/payments`).set('Authorization', `Bearer ${cashierToken}`).send({
      amount: 1200, payment_method: 'upi', reference: 'UTR-KHATA-1',
    });
    assert.equal(payOk.status, 200);
    assert.equal(Number(payOk.body.data.outstanding_balance), 0);

    const cashAdj = await request.post(`/api/v1/customers/${retailCustomer.id}/adjustments`).set('Authorization', `Bearer ${cashierToken}`).send({
      adjustment_type: 'debit', amount: 250, reason: 'Try unauthorized adjustment',
    });
    assert.equal(cashAdj.status, 403);

    const mgrAdj = await request.post(`/api/v1/customers/${retailCustomer.id}/adjustments`).set('Authorization', `Bearer ${managerToken}`).send({
      adjustment_type: 'debit', amount: 250, reason: 'Opening khata carry-forward',
    });
    assert.equal(mgrAdj.status, 200);
    assert.equal(Number(mgrAdj.body.data.outstanding_balance), 250);
  });

  it('4. validates Customer CSV Preview, strict vs valid-only partial handling, CSV Export & RBAC restrictions', async () => {
    assert.equal((await request.get('/api/v1/customers').set('Authorization', `Bearer ${invToken}`)).status, 403);
    assert.equal((await request.get('/api/v1/customers/export').set('Authorization', `Bearer ${invToken}`)).status, 403);
    assert.equal((await request.post('/api/v1/customers/import').set('Authorization', `Bearer ${invToken}`).send({ csv_text: 'name,phone\nA,9800000001' })).status, 403);

    const mixedCsv = [
      'name,phone,email,city,state',
      'Sneha Kulkarni,9811223344,,Nashik,Maharashtra',
      'Vikram Joshi,9811223355,vikram@joshi.in,Nagpur,Maharashtra',
      'Dup Existing,9820155667,,Pune,Maharashtra',
      ',123,bad-email,Mumbai,Maharashtra',
    ].join('\n');

    const prevRes = await request.post('/api/v1/customers/import/preview').set('Authorization', `Bearer ${cashierToken}`).send({ csv_text: mixedCsv });
    assert.equal(prevRes.status, 200);
    assert.equal(prevRes.body.data.validCount, 2);
    assert.equal(prevRes.body.data.duplicateCount, 1);
    assert.equal(prevRes.body.data.invalidCount, 1);

    const strictFail = await request.post('/api/v1/customers/import').set('Authorization', `Bearer ${cashierToken}`).send({ csv_text: mixedCsv });
    assert.equal(strictFail.status, 400);
    assert.equal(strictFail.body.error.code, 'IMPORT_VALIDATION_FAILED');
    assert.equal(strictFail.body.error.details.length, 2);

    const validOnly = await request.post('/api/v1/customers/import').set('Authorization', `Bearer ${cashierToken}`).send({
      csv_text: mixedCsv, import_valid_only: true,
    });
    assert.equal(validOnly.status, 201);
    assert.equal(validOnly.body.data.importedCount, 2);
    assert.equal(validOnly.body.data.rejectedCount, 2);

    const expRes = await request.get('/api/v1/customers/export').set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(expRes.status, 200);
    assert.match(expRes.text, /Sneha Kulkarni/);
    assert.match(expRes.text, /Vikram Joshi/);
  });
});

