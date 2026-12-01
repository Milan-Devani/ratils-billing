'use strict';

// Starts the real PostgreSQL backend for Playwright E2E verification with real transactional records.

process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.E2E_MODE = 'true';
process.env.PGLITE_DATA_DIR = process.env.PGLITE_DATA_DIR || 'memory://';
process.env.PORT = process.env.PORT || '5005';
process.env.SEED_OWNER_USERNAME = 'owner';
process.env.SEED_OWNER_PASSWORD = 'OwnerPassword123!';
process.env.SEED_OWNER_PIN = '1234';
process.env.SEED_SHOP_NAME = 'Kaveri Silk & General Emporium';

const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { query, closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');
const staffService = require('../src/services/staff.service');
const categoriesService = require('../src/services/categories.service');
const productsService = require('../src/services/products.service');
const suppliersService = require('../src/services/suppliers.service');
const purchasesService = require('../src/services/purchases.service');
const customersService = require('../src/services/customers.service');
const salesService = require('../src/services/sales.service');
const expensesService = require('../src/services/expenses.service');

async function seedLiveOperationalRecords() {
  const ownerRes = await query(
    `SELECT u.id, u.username, u.full_name, u.is_active, r.role_key, r.permissions
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = 'owner' LIMIT 1`
  );
  const owner = ownerRes.rows[0];

  await staffService.createStaff(
    {
      username: 'cashier1',
      full_name: 'Ramesh Counter',
      password: 'CashierPassword123!',
      role_key: 'sales_staff',
    },
    owner
  );

  const apparelCat = await categoriesService.saveCategory(null, { name: 'Ethnic Apparel', default_gst_rate: 5 }, owner);
  const electronicsCat = await categoriesService.saveCategory(null, { name: 'Accessories', default_gst_rate: 18 }, owner);

  const prod1 = await productsService.saveProduct(
    null,
    {
      name: 'Chanderi Cotton Kurta',
      category_id: apparelCat.id,
      brand: 'Kaveri Looms',
      hsn_code: '6205',
      gst_rate: 5,
      tax_inclusive: true,
      variants: [
        { sku: 'CHK-MAR-L', barcode: '8901002003004', attributes: { Size: 'L', Color: 'Maroon' }, purchase_price: 520, mrp: 1199, selling_price: 945, stock_qty: 14, low_stock_threshold: 5 },
        { sku: 'CHK-NVY-XL', barcode: '8901002003011', attributes: { Size: 'XL', Color: 'Navy' }, purchase_price: 520, mrp: 1199, selling_price: 945, stock_qty: 3, low_stock_threshold: 5 },
      ],
    },
    owner
  );

  const prod2 = await productsService.saveProduct(
    null,
    {
      name: 'Fast USB-C 30W Charger',
      category_id: electronicsCat.id,
      brand: 'VoltEdge',
      hsn_code: '8504',
      gst_rate: 18,
      tax_inclusive: true,
      variants: [
        { sku: 'CHG-30W-WHT', barcode: '8901002004001', purchase_price: 380, mrp: 899, selling_price: 708, stock_qty: 20, low_stock_threshold: 5 },
      ],
    },
    owner
  );

  const supplier = await suppliersService.saveSupplier(
    null,
    { name: 'Surat Handloom Traders', phone: '9822110099', city: 'Surat', state: 'Gujarat', gstin: '24AABCS1429B1Z1' },
    owner
  );

  await purchasesService.createPurchase(
    {
      supplier_id: supplier.id,
      supplier_invoice_number: 'SHT-2026-19',
      paid_amount: 3000,
      payment_method: 'bank_transfer',
      items: [{ variant_id: prod1.variants[0].id, quantity: 6, unit_cost: 520, gst_rate: 5 }],
    },
    owner
  );

  const todayMd = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(5, 10);
  const customer = await customersService.saveCustomer(
    null,
    { name: 'Priya Kulkarni', phone: '9876543210', city: 'Pune', state: 'Maharashtra', date_of_birth: `1994-${todayMd}`, whatsapp_opt_in: true },
    owner
  );

  const twoDaysAgoIso = new Date(Date.now() - 2 * 86400 * 1000).toISOString();
  await salesService.createPosSale(
    {
      sale_date: twoDaysAgoIso,
      items: [{ variant_id: prod1.variants[0].id, quantity: 1 }],
      payments: [{ payment_method: 'cash', amount: 945 }],
      cash_tendered: 1000,
    },
    owner
  );

  await salesService.createPosSale(
    {
      customer_id: customer.id,
      items: [
        { variant_id: prod1.variants[0].id, quantity: 2 },
        { variant_id: prod2.variants[0].id, quantity: 1 },
      ],
      payments: [{ payment_method: 'upi', amount: 2000, reference: 'UPI-4412' }],
    },
    owner
  );

  await salesService.createPosSale(
    {
      items: [{ variant_id: prod2.variants[0].id, quantity: 2 }],
      payments: [{ payment_method: 'cash', amount: 1500 }],
      cash_tendered: 1500,
    },
    owner
  );

  await expensesService.saveExpense(
    null,
    { title: 'Shop Electricity Bill', category_name: 'Electricity & Utilities', amount: 420, payment_method: 'upi' },
    owner
  );
}

(async () => {
  await runMigrations();
  await seedDatabase();
  await seedLiveOperationalRecords();
  const app = createApp();
  const port = Number(process.env.PORT) || 5005;
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`E2E Backend ready at http://127.0.0.1:${port}/api/v1`);
  });
  process.on('SIGTERM', () => server.close(() => closeDb().then(() => process.exit(0))));
  process.on('SIGINT', () => server.close(() => closeDb().then(() => process.exit(0))));
})();
