'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.JWT_SECRET = 'test-jwt-secret-step4-catalog-123456';
process.env.APPROVAL_SECRET = 'test-approval-secret-step4-catalog-123456';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

describe('Step 4: Categories, Products, Multi-Variants, Barcodes, CSV & Stock Immutability', () => {
  let request;
  let ownerToken;
  let managerToken;
  let cashierToken;
  let invToken;

  before(async () => {
    await runMigrations();
    await seedDatabase({
      shopName: 'Step4 Retail Mart',
      ownerUsername: 'owner',
      ownerPassword: 'OwnerPassword123!',
      ownerPin: '1234',
    });
    request = supertest(createApp());

    const ownerLogin = await request.post('/api/v1/auth/login').send({ username: 'owner', password: 'OwnerPassword123!' });
    ownerToken = ownerLogin.body.data.token;

    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'mgr1', full_name: 'Store Manager', password: 'MgrPassword123!', role_key: 'manager',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'cash1', full_name: 'Counter Cashier', password: 'CashPassword123!', role_key: 'sales_staff',
    });
    await request.post('/api/v1/staff').set('Authorization', `Bearer ${ownerToken}`).send({
      username: 'inv1', full_name: 'Godown Staff', password: 'InvPassword123!', role_key: 'inventory_staff',
    });

    managerToken = (await request.post('/api/v1/auth/login').send({ username: 'mgr1', password: 'MgrPassword123!' })).body.data.token;
    cashierToken = (await request.post('/api/v1/auth/login').send({ username: 'cash1', password: 'CashPassword123!' })).body.data.token;
    invToken = (await request.post('/api/v1/auth/login').send({ username: 'inv1', password: 'InvPassword123!' })).body.data.token;
  });

  after(async () => {
    await closeDb();
  });

  it('enforces Category pagination, deletion protection when products exist, and safe reassignment', async () => {
    const cat1 = await request.post('/api/v1/categories').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Mens Ethnic', description: 'Kurtas & Sherwanis', image_url: '/uploads/cat-mens.png', default_gst_rate: 5,
    });
    assert.equal(cat1.status, 201);
    const cat2 = await request.post('/api/v1/categories').set('Authorization', `Bearer ${managerToken}`).send({
      name: 'Festive Wear', description: 'Festive apparel', default_gst_rate: 12,
    });
    assert.equal(cat2.status, 201);

    // Simple product (no variants forced) in cat1
    const skuRes = await request.post('/api/v1/products/generate-sku').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Nehru Jacket', brand: 'Manyavar', count: 1,
    });
    assert.equal(skuRes.status, 200);
    assert.ok(skuRes.body.data.sku);

    const simpleProd = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Classic Linen Nehru Jacket',
      category_id: cat1.body.data.id,
      brand: 'Manyavar',
      unit_code: 'pcs',
      sku: skuRes.body.data.sku,
      purchase_price: 800,
      mrp: 1799,
      selling_price: 1499,
      gst_rate: 12,
      stock_qty: 12,
      low_stock_threshold: 4,
    });
    assert.equal(simpleProd.status, 201);
    assert.equal(simpleProd.body.data.has_variants, false);
    assert.equal(Number(simpleProd.body.data.variants[0].stock_qty), 12);

    // Deleting category containing product MUST fail with 409 unless reassigned
    const blockedDel = await request.delete(`/api/v1/categories/${cat1.body.data.id}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(blockedDel.status, 409);
    assert.equal(blockedDel.body.error.code, 'CATEGORY_HAS_PRODUCTS');

    // Inventory Staff cannot delete categories (403)
    const invDel = await request.delete(`/api/v1/categories/${cat2.body.data.id}`).set('Authorization', `Bearer ${invToken}`);
    assert.equal(invDel.status, 403);

    // Deleting cat1 WITH safe reassignment to cat2 moves products transactionally
    const safeDel = await request
      .delete(`/api/v1/categories/${cat1.body.data.id}?reassign_to_category_id=${cat2.body.data.id}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(safeDel.status, 200);
    assert.equal(safeDel.body.data.reassigned_count, 1);

    const movedProd = await request.get(`/api/v1/products/${simpleProd.body.data.id}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(movedProd.body.data.category_id, cat2.body.data.id);
  });

  it('validates multi-variant products, stock immutability on edit, barcodes, CSV I/O & 4-role RBAC', async () => {
    // Create product with 4 variants (Clothing sizes/colors + GST override on XXL > 1000)
    const multiProd = await request.post('/api/v1/products').set('Authorization', `Bearer ${invToken}`).send({
      name: 'Jaipuri Block Print Kurta',
      product_type: 'variant',
      brand: 'Anokhi',
      unit_code: 'pcs',
      gst_rate: 5,
      variants: [
        { sku: 'JBK-M-IND', attributes: { Size: 'M', Color: 'Indigo' }, purchase_price: 420, mrp: 999, selling_price: 849, stock_qty: 10 },
        { sku: 'JBK-L-IND', attributes: { Size: 'L', Color: 'Indigo' }, purchase_price: 420, mrp: 999, selling_price: 849, stock_qty: 8 },
        { sku: 'JBK-XL-MAR', attributes: { Size: 'XL', Color: 'Maroon' }, purchase_price: 440, mrp: 1099, selling_price: 949, stock_qty: 6 },
        { sku: 'JBK-XXL-MAR', attributes: { Size: 'XXL', Color: 'Maroon' }, purchase_price: 480, mrp: 1399, selling_price: 1149, gst_rate_override: 12, stock_qty: 4 },
      ],
    });
    assert.equal(multiProd.status, 201);
    assert.equal(multiProd.body.data.variants.length, 4);
    // Inventory staff does not have financials.read -> purchase_price stripped in response
    assert.equal(multiProd.body.data.variants[0].purchase_price, undefined);

    const varM = multiProd.body.data.variants[0];

    // Stock immutability: editing product or variant MUST NOT alter stock_qty even if stock_qty: 999 is passed
    const editVar = await request.put(`/api/v1/variants/${varM.id}`).set('Authorization', `Bearer ${ownerToken}`).send({
      selling_price: 899,
      stock_qty: 999,
    });
    assert.equal(editVar.status, 200);
    assert.equal(Number(editVar.body.data.stock_qty), 10);

    // Price history captured on selling_price update
    const detailRes = await request.get(`/api/v1/products/${multiProd.body.data.id}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(detailRes.status, 200);
    assert.ok(detailRes.body.data.price_history.length >= 1);

    // Edge cases: duplicate product name, duplicate SKU, negative price, empty name
    const dupName = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'jaipuri block print kurta', selling_price: 500,
    });
    assert.equal(dupName.status, 409);

    const dupSku = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Another Shirt', sku: 'JBK-M-IND', selling_price: 500,
    });
    assert.equal(dupSku.status, 409);

    const badPrice = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Invalid Price Item', selling_price: -50,
    });
    assert.equal(badPrice.status, 400);

    // Cashier cannot create products (403)
    const cashBlock = await request.post('/api/v1/products').set('Authorization', `Bearer ${cashierToken}`).send({
      name: 'Unauthorized Item', selling_price: 100,
    });
    assert.equal(cashBlock.status, 403);

    // Bulk assign Code 128 barcodes to missing variants + lookup + label PDF
    const bulkBc = await request.post('/api/v1/barcodes/assign-bulk').set('Authorization', `Bearer ${invToken}`).send({ only_missing: true });
    assert.equal(bulkBc.status, 200);
    assert.ok(bulkBc.body.data.assignedCount >= 4);
    const sampleCode = bulkBc.body.data.items[0].barcode;

    const lookup = await request.get(`/api/v1/barcodes/lookup?code=${encodeURIComponent(sampleCode)}`).set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(lookup.status, 200);
    assert.equal(lookup.body.data.purchase_price, undefined);

    // Duplicate barcode rejected
    const dupBc = await request.post('/api/v1/products').set('Authorization', `Bearer ${ownerToken}`).send({
      name: 'Dup Barcode Item', barcode: sampleCode, selling_price: 300,
    });
    assert.equal(dupBc.status, 409);

    const pdfRes = await request.post('/api/v1/barcodes/labels/pdf').set('Authorization', `Bearer ${cashierToken}`).send({
      items: [{ variant_id: varM.id, copies: 2 }],
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');

    // CSV Import & Export (with cost column hidden for Cashier)
    const csvPayload = [
      'product_name,product_type,category_name,brand,unit_code,gst_rate,variant_name,attributes_json,sku,purchase_price,mrp,selling_price,stock_qty',
      'Basmati Rice Pack,variant,Groceries,Daawat,pack,5,1 kg,"{""Weight"":""1 kg""}",BRP-1KG,95,140,125,30',
      'Basmati Rice Pack,variant,Groceries,Daawat,pack,5,5 kg,"{""Weight"":""5 kg""}",BRP-5KG,450,680,599,15',
    ].join('\n');

    const csvImp = await request.post('/api/v1/products/import').set('Authorization', `Bearer ${ownerToken}`).send({ csv_text: csvPayload });
    assert.equal(csvImp.status, 201);
    assert.equal(csvImp.body.data.importedCount, 1);
    assert.equal(csvImp.body.data.importedVariantsCount, 2);

    const ownerCsv = await request.get('/api/v1/products/export?format=csv').set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(ownerCsv.status, 200);
    assert.ok(ownerCsv.text.includes('purchase_price'));

    const cashierCsv = await request.get('/api/v1/products/export?format=csv').set('Authorization', `Bearer ${cashierToken}`);
    assert.equal(cashierCsv.status, 200);
    assert.ok(!cashierCsv.text.includes('purchase_price'));
  });
});
