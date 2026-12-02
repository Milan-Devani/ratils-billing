'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.JWT_SECRET = 'test-jwt-secret-step6-pos-billing-998877';
process.env.APPROVAL_SECRET = 'test-approval-secret-step6-pos-billing-998877';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const db = require('../src/db/postgres');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

describe('Step 6: POS Billing, Tenders, Invoices, Returns, RBAC & Concurrency', () => {
  let request;
  let ownerToken;
  let managerToken;
  let cashierToken;
  let invToken;
  let varIncl;
  let varExcl;
  let varLimited;
  let custIntra;
  let custInter;

  before(async () => {
    await runMigrations();
    await seedDatabase({
      shopName: 'Step6 Bazaar POS',
      shopState: 'Maharashtra',
      shopStateCode: '27',
      ownerUsername: 'owner',
      ownerPassword: 'OwnerPassword123!',
      ownerPin: '1234',
    });
    request = supertest(createApp());

    ownerToken = (await request.post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' })).body.data.token;

    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'mgr6', full_name: 'Meera Manager', password: 'MgrPassword123!', role_key: 'manager', manager_pin: '4321',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'cash6', full_name: 'Rohan Cashier', password: 'CashPassword123!', role_key: 'sales_staff',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'inv6', full_name: 'Gopal Godown', password: 'InvPassword123!', role_key: 'inventory_staff',
    });

    managerToken = (await request.post('/api/v1/auth/login').send({ username: 'mgr6', password: 'MgrPassword123!' })).body.data.token;
    cashierToken = (await request.post('/api/v1/auth/login').send({ username: 'cash6', password: 'CashPassword123!' })).body.data.token;
    invToken = (await request.post('/api/v1/auth/login').send({ username: 'inv6', password: 'InvPassword123!' })).body.data.token;

    const p1 = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Banarasi Silk Stole',
      gst_rate: 12,
      tax_inclusive: true,
      variants: [{ sku: 'STO-RED', purchase_price: 500, mrp: 1200, selling_price: 1120, stock_qty: 20 }],
    });
    varIncl = p1.body.data.variants[0];

    const p2 = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Brass Pooja Thali',
      gst_rate: 18,
      tax_inclusive: false,
      variants: [{ sku: 'THL-BRS', purchase_price: 400, mrp: 950, selling_price: 800, stock_qty: 15 }],
    });
    varExcl = p2.body.data.variants[0];

    const p3 = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Limited Edition Zari Box',
      gst_rate: 12,
      tax_inclusive: true,
      variants: [{ sku: 'ZRI-ONE', purchase_price: 600, mrp: 1500, selling_price: 1120, stock_qty: 1 }],
    });
    varLimited = p3.body.data.variants[0];

    custIntra = (await request.post('/api/v1/customers').set('Authorization', `Bearer ${cashierToken}`).send({
      name: 'Asha Kulkarni', phone: '9820011223', state: 'Maharashtra',
    })).body.data;

    custInter = (await request.post('/api/v1/customers').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Surat Silk House', phone: '9825099887', state: 'Gujarat', gstin: '24AABCS1429B1Z1',
    })).body.data;
  });

  after(async () => {
    await closeDb();
  });

  it('1. calculates inclusive & exclusive GST (CGST+SGST vs Inter-State IGST), discounts & cash change accurately', async () => {
    // Intra-state preview: 1x inclusive (1120 @ 12% => taxable 1000, tax 120) + 1x exclusive (800 @ 18% => taxable 800, tax 144) = 2064
    const prevIntra = await request.post('/api/v1/sales/preview').set('Authorization', `Bearer ${cashierToken}`).send({
      customer_id: custIntra.id,
      items: [
        { variant_id: varIncl.id, quantity: 1 },
        { variant_id: varExcl.id, quantity: 1 },
      ],
    });
    assert.equal(prevIntra.status, 200);
    assert.equal(Number(prevIntra.body.data.taxableTotal), 1800);
    assert.equal(Number(prevIntra.body.data.cgstTotal), 132);
    assert.equal(Number(prevIntra.body.data.sgstTotal), 132);
    assert.equal(Number(prevIntra.body.data.igstTotal), 0);
    assert.equal(Number(prevIntra.body.data.grandTotal), 2064);
    assert.equal(prevIntra.body.data.historicalCostTotal, undefined); // Stripped for cashier!

    // Inter-state sale (Gujarat GSTIN) with Cash Received Rs. 2100 -> Change Returned Rs. 36, client-spoofed grand_total ignored!
    const saleRes = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      idempotency_key: 'step6-sale-inter-1',
      customer_id: custInter.id,
      grand_total: 10, // Spoof attempt — must be ignored by server!
      payment_method: 'cash',
      paid_amount: 2064,
      cash_tendered: 2100,
      items: [
        { variant_id: varIncl.id, quantity: 1 },
        { variant_id: varExcl.id, quantity: 1 },
      ],
    });
    assert.equal(saleRes.status, 201);
    assert.equal(saleRes.body.data.is_inter_state, true);
    assert.equal(Number(saleRes.body.data.igst_amount), 264);
    assert.equal(Number(saleRes.body.data.cgst_amount), 0);
    assert.equal(Number(saleRes.body.data.grand_total), 2064);
    assert.equal(Number(saleRes.body.data.change_returned), 36);
    assert.equal(saleRes.body.data.total_historical_cost, undefined);

    // Idempotent replay with identical key returns 200 without double-deducting stock
    const replay = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      idempotency_key: 'step6-sale-inter-1',
      customer_id: custInter.id,
      items: [{ variant_id: varIncl.id, quantity: 1 }, { variant_id: varExcl.id, quantity: 1 }],
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.id, saleRes.body.data.id);
  });

  it('2. enforces RBAC, discount cap + Manager PIN override, and blocks sensitive card credentials', async () => {
    // Inventory staff forbidden from POS checkout & sales list
    const invBlocked = await request.post('/api/v1/sales').set('Authorization', `Bearer ${invToken}`).send({
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(invBlocked.status, 403);

    // Sensitive card number / CVV rejected
    const badCard = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      payment_method: 'card',
      payment_reference: '4111222233334444',
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(badCard.status, 400);
    assert.equal(badCard.body.error.code, 'CARD_CREDENTIALS_FORBIDDEN');

    const badCvv = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      payment_method: 'card',
      cvv: '123',
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(badCvv.status, 400);

    // Cashier blocked on 15% discount (> 5% cap) without Manager PIN
    const discBlocked = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      invoice_discount_type: 'percent',
      invoice_discount_input: 15,
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(discBlocked.status, 403);
    assert.equal(discBlocked.body.error.code, 'MANAGER_APPROVAL_REQUIRED');

    // Verify Manager PIN and complete discounted split-tender sale
    const pinRes = await request.post('/api/v1/auth/verify-manager-pin').set('Authorization', `Bearer ${cashierToken}`).send({
      pin: '4321', action: 'discount_override', reason: 'Festive offer',
    });
    assert.equal(pinRes.status, 200);

    const approvedSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      invoice_discount_type: 'percent',
      invoice_discount_input: 15,
      approval_token: pinRes.body.data.approvalToken,
      payments: [
        { payment_method: 'cash', amount: 500 },
        { payment_method: 'upi', amount: 452, reference: 'UTR-SPLIT-99' },
      ],
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(approvedSale.status, 201);
    assert.equal(approvedSale.body.data.primary_payment_method, 'split');
    assert.equal(approvedSale.body.data.payments.length, 2);
  });

  it('3. handles partial/credit sales, settlement payments, overpayment guard, and printable PDF/HTML/Thermal outputs', async () => {
    const walkInCredit = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      paid_amount: 100,
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(walkInCredit.status, 400);

    const creditSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({
      customer_id: custIntra.id,
      payment_method: 'upi',
      paid_amount: 400,
      payment_reference: 'UTR-PART-1',
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(creditSale.status, 201);
    assert.equal(creditSale.body.data.payment_status, 'partial');
    assert.equal(Number(creditSale.body.data.balance_due), 720);

    const overPay = await request.post(`/api/v1/sales/${creditSale.body.data.id}/payments`).set('Authorization', `Bearer ${cashierToken}`).send({
      payment_method: 'upi', amount: 900,
    });
    assert.equal(overPay.status, 400);
    assert.equal(overPay.body.error.code, 'OVERPAYMENT_NOT_ALLOWED');

    const settleRes = await request.post(`/api/v1/sales/${creditSale.body.data.id}/payments`).set('Authorization', `Bearer ${cashierToken}`).send({
      payment_method: 'cash', amount: 750, idempotency_key: 'settle-key-1',
    });
    assert.equal(settleRes.status, 200);
    assert.equal(settleRes.body.data.payment_status, 'paid');
    assert.equal(Number(settleRes.body.data.balance_due), 0);
    assert.equal(Number(settleRes.body.data.change_due), 30);

    const [pdfRes, a4Res, thRes] = await Promise.all([
      request.get(`/api/v1/sales/${creditSale.body.data.id}/pdf`).set('Authorization', `Bearer ${cashierToken}`),
      request.get(`/api/v1/sales/${creditSale.body.data.id}/print?format=html`).set('Authorization', `Bearer ${cashierToken}`),
      request.get(`/api/v1/sales/${creditSale.body.data.id}/thermal?format=html&width=80mm`).set('Authorization', `Bearer ${cashierToken}`),
    ]);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers['content-type'], /application\/pdf/);
    assert.equal(a4Res.status, 200);
    assert.ok(a4Res.text.includes(creditSale.body.data.invoice_number));
    assert.ok(!a4Res.text.includes('500.00'));
    assert.equal(thRes.status, 200);
    assert.ok(thRes.text.includes('80mm'));
  });

  it('4. processes partial & damaged returns with explicit restock rules, blocks over-returns, and voids unreturned bills', async () => {
    const startStock = Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varIncl.id])).rows[0].stock_qty);

    const sale3 = await request.post('/api/v1/sales').set('Authorization', `Bearer ${managerToken}`).send({
      payment_method: 'cash',
      items: [{ variant_id: varIncl.id, quantity: 3 }],
    });
    assert.equal(sale3.status, 201);
    const saleItemId = sale3.body.data.items[0].id;

    // Good return with restock=true -> stock +1
    const retGood = await request.post(`/api/v1/sales/${sale3.body.data.id}/returns`).set('Authorization', `Bearer ${managerToken}`).send({
      refund_method: 'cash',
      reason: 'Size exchange',
      items: [{ sale_item_id: saleItemId, quantity: 1, restock_condition: 'good', restock: true }],
    });
    assert.equal(retGood.status, 201);
    assert.equal(Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varIncl.id])).rows[0].stock_qty), startStock - 2);

    // Damaged return -> stock unchanged!
    const retDamaged = await request.post(`/api/v1/sales/${sale3.body.data.id}/returns`).set('Authorization', `Bearer ${managerToken}`).send({
      refund_method: 'upi',
      refund_reference: 'UTR-REF-1',
      reason: 'Torn border',
      items: [{ sale_item_id: saleItemId, quantity: 1, restock_condition: 'damaged', restock: false }],
    });
    assert.equal(retDamaged.status, 201);
    assert.equal(Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varIncl.id])).rows[0].stock_qty), startStock - 2);

    // Over-return rejected
    const overRet = await request.post(`/api/v1/sales/${sale3.body.data.id}/returns`).set('Authorization', `Bearer ${managerToken}`).send({
      items: [{ sale_item_id: saleItemId, quantity: 2, restock_condition: 'good' }],
    });
    assert.equal(overRet.status, 409);
    assert.equal(overRet.body.error.code, 'EXCEEDS_SOLD_QTY');

    // Void blocked when credit notes exist, allowed on unreturned invoice
    const voidBlocked = await request.post(`/api/v1/sales/${sale3.body.data.id}/cancel`).set('Authorization', `Bearer ${managerToken}`).send({ reason: 'Try void' });
    assert.equal(voidBlocked.status, 409);

    const freshSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${managerToken}`).send({
      items: [{ variant_id: varExcl.id, quantity: 2 }],
    });
    const preVoid = Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varExcl.id])).rows[0].stock_qty);
    const voidOk = await request.post(`/api/v1/sales/${freshSale.body.data.id}/cancel`).set('Authorization', `Bearer ${managerToken}`).send({ reason: 'Void test' });
    assert.equal(voidOk.status, 200);
    assert.equal(Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varExcl.id])).rows[0].stock_qty), preVoid + 2);
  });

  it('5. prevents overselling under concurrent limited-stock checkouts and rolls back failed sales atomically', async () => {
    const [r1, r2] = await Promise.all([
      request.post('/api/v1/sales').set('Authorization', `Bearer ${cashierToken}`).send({ items: [{ variant_id: varLimited.id, quantity: 1 }] }),
      request.post('/api/v1/sales').set('Authorization', `Bearer ${managerToken}`).send({ items: [{ variant_id: varLimited.id, quantity: 1 }] }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [201, 409]);
    assert.equal(Number((await db.query('SELECT stock_qty FROM product_variants WHERE id = $1', [varLimited.id])).rows[0].stock_qty), 0);

    const countBefore = Number((await db.query('SELECT COUNT(*)::int AS c FROM sales')).rows[0].c);
    const badGstinSale = await request.post('/api/v1/sales').set('Authorization', `Bearer ${ownerToken}`).send({
      customer_gstin: 'INVALID_GSTIN_999',
      items: [{ variant_id: varIncl.id, quantity: 1 }],
    });
    assert.equal(badGstinSale.status, 400);
    assert.equal(Number((await db.query('SELECT COUNT(*)::int AS c FROM sales')).rows[0].c), countBefore);
  });
});


