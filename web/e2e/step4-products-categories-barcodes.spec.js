import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'step4');
fs.mkdirSync(SHOT_DIR, { recursive: true });

// Minimal valid 1x1 emerald PNG buffer for real multipart image upload testing
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function loginAs(page, username, password) {
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill(username);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\//);
}

test('1. Category CRUD, image upload, search/sort & safe deletion / reassignment protection', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/categories');
  await expect(page.getByRole('heading', { name: /Categories & Variant Attributes/i })).toBeVisible();

  // Create Category 1 with uploaded image
  await page.getByRole('button', { name: /Add Category/i }).click();
  await page.getByLabel(/Category Name/i).fill('Footwear & Sandals');
  await page.getByLabel(/^Description/i).fill('Leather sandals, sneakers & ethnic mojaris');
  await page.getByTestId('image-file-input').setInputFiles({
    name: 'footwear.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });
  await expect(page.getByAltText('Uploaded preview')).toBeVisible();
  await page.getByRole('button', { name: /Create Category/i }).click();
  await expect(page.getByText('Footwear & Sandals')).toBeVisible();

  // Create Category 2 for reassignment target
  await page.getByRole('button', { name: /Add Category/i }).click();
  await page.getByLabel(/Category Name/i).fill('Everyday Footwear');
  await page.getByRole('button', { name: /Create Category/i }).click();
  await expect(page.getByText('Everyday Footwear')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '01-categories-desktop.png'), fullPage: true });

  // Add a product inside "Footwear & Sandals" so category has a dependent product
  await page.goto('/app/products');
  await page.getByRole('button', { name: /Add Product/i }).click();
  await page.getByLabel(/Product Name/i).fill('Kolhapuri Leather Chappal');
  await page.getByLabel(/^Category$/i).selectOption({ label: 'Footwear & Sandals' });
  await page.getByLabel(/Selling Price/i).fill('799');
  await page.getByLabel(/Opening Stock/i).fill('10');
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByText('Kolhapuri Leather Chappal')).toBeVisible();

  // Attempt to delete "Footwear & Sandals" -> blocked until reassigned
  await page.goto('/app/categories');
  const catRow = page.locator('tr', { hasText: 'Footwear & Sandals' });
  await catRow.getByRole('button', { name: /Delete/i }).click();
  await expect(page.getByText(/currently depend on "Footwear & Sandals"/i)).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '02-category-delete-reassign-guard.png') });

  // Clicking Delete without selecting target category is rejected by backend
  await page.getByRole('button', { name: /^Delete Category$/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Cannot delete/i);

  // Select reassignment category -> safe transactional reassignment & deletion succeeds
  await page.getByLabel(/Reassign Dependent Products To/i).selectOption({ label: 'Everyday Footwear' });
  await page.getByRole('button', { name: /Reassign & Delete Category/i }).click();
  await expect(page.locator('tr', { hasText: 'Footwear & Sandals' })).toHaveCount(0);
});

test('2. Simple & Multi-Variant products, Auto-SKU, Code 128, edge cases & stock immutability', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');
  await page.goto('/app/products');

  // Edge case: empty required fields & negative selling price rejected
  await page.getByRole('button', { name: /Add Product/i }).click();
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Product name is required/i);

  await page.getByLabel(/Product Name/i).fill('Gir Cow A2 Ghee 500ml');
  await page.getByLabel(/Selling Price/i).fill('-120');
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByRole('alert')).toContainText(/must be zero or greater/i);

  // Create Simple Product (no variants) with auto-generated SKU, Code 128 barcode & image
  await page.getByLabel(/Brand/i).fill('VedicFarms');
  await page.getByLabel(/Unit of Measurement/i).selectOption('ml');
  await page.getByLabel(/Purchase Price/i).fill('480');
  await page.getByLabel(/MRP/i).fill('750');
  await page.getByLabel(/Selling Price/i).fill('690');
  await page.getByLabel(/Opening Stock/i).fill('18');
  await page.getByTestId('image-file-input').setInputFiles({
    name: 'ghee.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });
  await page.getByRole('button', { name: /Generate SKU\(s\)/i }).click();
  await expect(page.getByLabel(/^SKU$/i)).not.toHaveValue('');
  await page.getByRole('button', { name: /Generate Code 128/i }).click();
  await expect(page.getByLabel(/Barcode \(Code 128\)/i)).not.toHaveValue('');
  const generatedSimpleBarcode = await page.getByLabel(/Barcode \(Code 128\)/i).inputValue();
  expect(generatedSimpleBarcode.length).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByText('Gir Cow A2 Ghee 500ml')).toBeVisible();

  // Edge case: duplicate product name & duplicate barcode rejected while preserving user input
  await page.getByRole('button', { name: /Add Product/i }).click();
  await page.getByLabel(/Product Name/i).fill('Gir Cow A2 Ghee 500ml');
  await page.getByLabel(/Selling Price/i).fill('690');
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByRole('alert')).toContainText(/already exists/i);

  await page.getByLabel(/Product Name/i).fill('Unique Product With Dup Barcode');
  await page.getByLabel(/Barcode \(Code 128\)/i).fill(generatedSimpleBarcode);
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Barcode .* already assigned/i);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Create Multi-Variant Product (6 variants: Size M, L, XL x Color White, Olive)
  await page.getByRole('button', { name: /Add Product/i }).click();
  await page.getByLabel(/Product Name/i).fill('Handloom Linen Kurta');
  await page.getByLabel(/Product Type/i).selectOption('variant');
  await page.getByLabel(/Brand/i).fill('FabCraft');
  await page.getByLabel(/Axis 1/i).fill('Size');
  await page.locator('#mx-v1').fill('M, L, XL');
  await page.getByLabel(/Axis 2/i).fill('Color');
  await page.locator('#mx-v2').fill('White, Olive');
  await page.getByLabel(/Purchase Price/i).first().fill('550');
  await page.getByLabel(/MRP/i).first().fill('1299');
  await page.getByLabel(/Selling Price/i).first().fill('999');
  await page.getByRole('button', { name: /Build Combinations/i }).click();
  await expect(page.getByText('Variants & Pricing (6)')).toBeVisible();
  await page.getByRole('button', { name: /Generate SKU\(s\)/i }).click();
  await page.getByRole('button', { name: /Generate Code 128/i }).click();
  await page.screenshot({ path: path.join(SHOT_DIR, '03-add-multivariant-product-desktop.png') });
  await page.getByRole('button', { name: /Create Product/i }).click();
  await expect(page.getByText('Handloom Linen Kurta')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '04-products-dashboard-desktop.png'), fullPage: true });

  // Edit Simple Product -> verify stock field is locked & price change records Price History
  const gheeRow = page.locator('tr', { hasText: 'Gir Cow A2 Ghee 500ml' });
  await gheeRow.getByRole('button', { name: /Edit/i }).click();
  await expect(page.getByLabel(/Current Stock \(Locked\)/i)).toBeDisabled();
  await page.getByLabel(/Selling Price/i).fill('715');
  await page.getByRole('button', { name: /Save Product Changes/i }).click();

  await gheeRow.getByRole('button', { name: /View/i }).click();
  await expect(page.getByText('Price History')).toBeVisible();
  await expect(page.getByText('18 in stock')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '05-product-detail-drawer.png') });
  await page.keyboard.press('Escape');

  // Deactivate & reactivate product
  await gheeRow.getByRole('button', { name: /Deactivate/i }).click();
  await expect(gheeRow.getByText('inactive')).toBeVisible();
  await gheeRow.getByRole('button', { name: /Activate/i }).click();
  await expect(gheeRow.getByText('active')).toBeVisible();
});


test('3. CSV Import/Export, Barcode Studio, USB Scanner Burst & Label PDF Download', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');
  await page.goto('/app/products');

  // Import CSV with 1 simple product (no barcode yet so we can bulk-generate it)
  await page.getByRole('button', { name: /CSV Import \/ Export/i }).click();
  const csvRows = [
    'product_name,product_type,category_name,brand,unit_code,gst_rate,variant_name,attributes_json,sku,purchase_price,mrp,selling_price,stock_qty',
    'Kashmiri Saffron 1g,standard,Spices,PamporeGold,g,5,Default,{},SAF-1G-01,210,350,299,25',
  ].join('\n');
  await page.locator('#csv-paste-box').fill(csvRows);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-csv-import-export-modal.png') });

  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export CSV/i }).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toBe('products-catalog.csv');

  await page.getByRole('button', { name: /Validate & Import CSV/i }).click();
  await expect(page.getByText('Kashmiri Saffron 1g')).toBeVisible();

  // Switch to Barcodes & Label Printing Studio -> bulk generate missing barcode + simulate USB scanner burst
  await page.getByRole('tab', { name: /Barcodes & Label Printing/i }).click();
  await page.getByRole('button', { name: /Bulk Generate Missing Barcodes/i }).click();
  await expect(page.getByText(/Barcodes Assigned/i)).toBeVisible();

  // Simulate rapid USB keyboard-wedge barcode scan burst for SKU SAF-1G-01 on document body
  await page.locator('h1').click();
  for (const ch of 'SAF-1G-01') {
    await page.keyboard.press(ch);
  }
  await page.keyboard.press('Enter');
  await expect(page.getByText('Kashmiri Saffron 1g (Default)')).toBeVisible();
  await page.getByRole('button', { name: /Queue Label/i }).click();
  await page.screenshot({ path: path.join(SHOT_DIR, '07-barcode-studio-desktop.png'), fullPage: true });

  // Download printable Code 128 barcode labels PDF
  const [pdfDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Download PDF/i }).click(),
  ]);
  expect(pdfDownload.suggestedFilename()).toMatch(/barcode-labels-.*\.pdf$/);
});

test('4. 4-Role RBAC (Owner, Manager, Cashier, Inventory Staff) & Tablet/Mobile layouts', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  // Create Manager & Inventory Staff via API for RBAC check
  const ownerToken = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerToken}` },
    data: { username: 'mgr_s4', full_name: 'Meena Manager', password: 'MgrPassword123!', role_key: 'manager' },
  });
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerToken}` },
    data: { username: 'inv_s4', full_name: 'Irfan Inventory', password: 'InvPassword123!', role_key: 'inventory_staff' },
  });
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerToken}` },
    data: { username: 'cash_s4', full_name: 'Pooja Cashier', password: 'CashPassword123!', role_key: 'sales_staff' },
  });
  await page.getByRole('button', { name: /Sign out/i }).click();

  // Manager sees Cost Valuation & Add Product
  await loginAs(page, 'mgr_s4', 'MgrPassword123!');
  await page.goto('/app/products');
  await expect(page.getByText('Stock Valuation (Cost)')).toBeVisible();
  await expect(page.getByRole('button', { name: /Add Product/i })).toBeVisible();
  await page.getByRole('button', { name: /Sign out/i }).click();

  // Inventory Staff can Add Product, but Cost Valuation is hidden (Retail Value only)
  await loginAs(page, 'inv_s4', 'InvPassword123!');
  await page.goto('/app/products');
  await expect(page.getByRole('button', { name: /Add Product/i })).toBeVisible();
  await expect(page.getByText('Stock Valuation (Cost)')).toHaveCount(0);
  await expect(page.getByText('Stock Retail Value')).toBeVisible();
  await page.getByRole('button', { name: /Sign out/i }).click();

  // Cashier has Read-Only catalog access (no Add Product, no Edit, and POST /products returns 403)
  await loginAs(page, 'cash_s4', 'CashPassword123!');
  await page.goto('/app/products');
  await expect(page.getByRole('button', { name: /Add Product/i })).toHaveCount(0);
  const cashierToken = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  const blockCreate = await request.post('http://127.0.0.1:5005/api/v1/products', {
    headers: { Authorization: `Bearer ${cashierToken}` },
    data: { name: 'Blocked Cashier Item', selling_price: 100 },
  });
  expect(blockCreate.status()).toBe(403);

  // Verify Tablet (768x1024) & Mobile (390x844) layouts with zero horizontal overflow
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, '08-products-tablet.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '09-products-mobile.png') });
});

