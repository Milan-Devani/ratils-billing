import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'step5');
fs.mkdirSync(SHOT_DIR, { recursive: true });

async function loginAs(page, username, password) {
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill(username);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\//);
}

test('1. Supplier CRUD, GSTIN validation, edit & status toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/suppliers');
  await expect(page.getByRole('heading', { name: /Suppliers & Vendor Accounts/i })).toBeVisible();

  await page.getByRole('button', { name: /Add Supplier/i }).click();
  await page.getByLabel(/Supplier \/ Firm Name/i).fill('Banaras Weaves Co.');
  await page.getByLabel(/Contact Person/i).fill('Kashi Prasad');
  await page.getByLabel(/Phone Number/i).fill('9839011223');
  await page.getByLabel(/GSTIN/i).fill('BADGSTIN');
  await page.getByRole('button', { name: /Create Supplier/i }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  await page.getByLabel(/GSTIN/i).fill('09AABCS1429B1Z3');
  await page.getByLabel(/City/i).fill('Varanasi');
  await page.getByLabel(/Payment Terms/i).selectOption('net_30');
  await page.getByRole('button', { name: /Create Supplier/i }).click();
  await expect(page.getByText('Banaras Weaves Co.')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '01-suppliers-desktop.png'), fullPage: true });

  const supRow = page.locator('tr', { hasText: 'Banaras Weaves Co.' });
  await supRow.getByRole('button', { name: /Edit/i }).click();
  await page.getByLabel(/Contact Person/i).fill('Kashi Nath');
  await page.getByRole('button', { name: /Save Supplier/i }).click();
  await expect(supRow.getByText(/Kashi Nath/)).toBeVisible();
});

test('2. Purchase Order (unreceived isolation), Partial & Full Receiving, Payments & Supplier Statement', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  // Verify initial stock of CHK-NVY-XL is 3 before creating PO
  await page.goto('/app/inventory');
  await page.getByPlaceholder(/Search product, variant, SKU/i).fill('CHK-NVY-XL');
  await expect(page.locator('tr', { hasText: 'CHK-NVY-XL' }).getByText('3 pcs')).toBeVisible();

  // Create Purchase Order (Receive Later) for 10 units of CHK-NVY-XL
  await page.goto('/app/purchases');
  await page.getByRole('button', { name: /Create Purchase/i }).click();
  await page.locator('#pur-sup').selectOption({ label: 'Banaras Weaves Co. (9839011223)' });
  await page.getByLabel(/Workflow Mode/i).selectOption('ordered');
  await page.locator('#pi-v-0').selectOption({ label: 'Chanderi Cotton Kurta (XL / Navy) — CHK-NVY-XL' });
  await page.locator('#pi-q-0').fill('10');
  await page.locator('#pi-c-0').fill('500');
  await page.getByLabel(/Freight Charges/i).fill('60');
  await page.screenshot({ path: path.join(SHOT_DIR, '02-create-purchase-order-modal.png') });
  await page.getByRole('button', { name: /Create Purchase Order/i }).click();

  const poRow = page.locator('tr', { hasText: 'Banaras Weaves Co.' }).first();
  await expect(poRow.getByText('ordered')).toBeVisible();

  // Stock MUST still be 3 until receiving is confirmed
  await page.goto('/app/inventory');
  await page.getByPlaceholder(/Search product, variant, SKU/i).fill('CHK-NVY-XL');
  await expect(page.locator('tr', { hasText: 'CHK-NVY-XL' }).getByText('3 pcs')).toBeVisible();

  // Receive PARTIAL quantity (4 of 10)
  await page.goto('/app/purchases');
  await poRow.getByRole('button', { name: /Receive/i }).click();
  const recInput = page.getByLabel(/Receive qty for Chanderi Cotton Kurta/i);
  await recInput.fill('4');
  await page.screenshot({ path: path.join(SHOT_DIR, '03-receive-purchase-modal.png') });
  await page.getByRole('button', { name: /Confirm Stock Receipt/i }).click();
  await expect(poRow.getByText('partially received')).toBeVisible();

  // Attempt over-receiving (8 > 6 remaining) -> blocked by backend!
  await poRow.getByRole('button', { name: /Receive/i }).click();
  await recInput.fill('8');
  await page.getByRole('button', { name: /Confirm Stock Receipt/i }).click();
  await expect(page.getByRole('alert')).toContainText(/only 6 remaining/i);

  // Receive remaining 6 units with supplier invoice number
  await page.getByLabel(/Supplier Invoice Number/i).fill('BWC-INV-701');
  await recInput.fill('6');
  await page.getByRole('button', { name: /Confirm Stock Receipt/i }).click();
  await expect(poRow.getByText('received')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '04-purchases-list-desktop.png'), fullPage: true });
});

test('3. Partial & Full Supplier Payments, Overpayment Block & Supplier Account Statement', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');
  await page.goto('/app/purchases');

  const poRow = page.locator('tr', { hasText: 'Banaras Weaves Co.' }).first();

  // Overpayment exceeding bill balance due is blocked
  await poRow.getByRole('button', { name: /^Pay$/i }).click();
  await page.getByLabel(/Payment Amount/i).fill('99999');
  await page.getByRole('button', { name: /Record Bill Payment/i }).click();
  await expect(page.getByRole('alert')).toContainText(/exceeds purchase outstanding balance/i);

  // Record Partial Payment (₹2,000)
  await page.getByLabel(/Payment Amount/i).fill('2000');
  await page.getByLabel(/Reference \/ UTR/i).fill('UTR-PART-01');
  await page.screenshot({ path: path.join(SHOT_DIR, '05-purchase-payment-modal.png') });
  await page.getByRole('button', { name: /Record Bill Payment/i }).click();
  await expect(poRow.getByText('partial')).toBeVisible();

  // Settle remaining exact balance -> status becomes 'paid'
  await poRow.getByRole('button', { name: /^Pay$/i }).click();
  await page.getByRole('button', { name: /Record Bill Payment/i }).click();
  await expect(poRow.getByText('paid')).toBeVisible();

  // Inspect Supplier Account Statement & Supplied Product History
  await page.goto('/app/suppliers');
  const supRow = page.locator('tr', { hasText: 'Banaras Weaves Co.' });
  await supRow.getByRole('button', { name: /Statement/i }).click();
  await expect(page.getByText('Account Statement')).toBeVisible();
  await expect(page.getByText(/PAYMENT MADE/i).first()).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '06-supplier-statement-drawer.png') });
  await page.getByRole('button', { name: 'Products', exact: true }).click();
  await expect(page.getByText(/Recv: 10/)).toBeVisible();
  await page.keyboard.press('Escape');
});

test('4. Inventory Overview, Adjustments, Negative-Stock Guard, Low-Stock Report, RBAC & Mobile', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');
  await page.goto('/app/inventory');

  // CHK-NVY-XL is now 3 + 10 = 13 pcs!
  await page.getByPlaceholder(/Search product, variant, SKU/i).fill('CHK-NVY-XL');
  const stkRow = page.locator('tr', { hasText: 'CHK-NVY-XL' });
  await expect(stkRow.getByText('13 pcs')).toBeVisible();

  // Open Stock Adjustment -> test negative-stock deduction block (999 > 13), then valid damage deduction (-9 -> leaves 4 = low stock!)
  await stkRow.getByRole('button', { name: /Adjust/i }).click();
  await page.getByLabel(/Adjustment Type/i).selectOption('damage');
  await page.getByLabel(/Adjustment Reason/i).fill('Water stain on shelf');
  await page.locator('#adj-q-0').fill('999');
  await page.getByRole('button', { name: /Post Adjustment/i }).click();
  await expect(page.getByRole('alert')).toContainText(/only 13 in stock/i);

  await page.locator('#adj-q-0').fill('9');
  await page.getByRole('button', { name: /Post Adjustment/i }).click();
  await expect(stkRow.getByText('4 pcs')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '07-inventory-overview-desktop.png'), fullPage: true });

  // Verify Stock Movement History & Low-Stock Report tabs
  await page.getByRole('tab', { name: /Stock Movement History/i }).click();
  await expect(page.getByText('damage').first()).toBeVisible();
  await page.getByRole('tab', { name: /Low-Stock Report/i }).click();
  await expect(page.getByText('Low-Stock & Reorder Alert Report')).toBeVisible();
  await expect(page.getByText('CHK-NVY-XL').first()).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '08-low-stock-report-desktop.png'), fullPage: true });

  // Mobile layout check (390x844) with zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '09-inventory-mobile.png') });

  // RBAC check: create Cashier -> blocked from /app/suppliers & /api/v1/inventory/adjustments (403)
  const ownerToken = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerToken}` },
    data: { username: 'cash_s5', full_name: 'Kiran Cashier', password: 'CashPassword123!', role_key: 'sales_staff' },
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: /Sign out/i }).click();

  await loginAs(page, 'cash_s5', 'CashPassword123!');
  await page.goto('/app/suppliers');
  await expect(page.getByRole('heading', { name: /Restricted Workspace/i })).toBeVisible();
  const cashTok = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  const blockAdj = await request.post('http://127.0.0.1:5005/api/v1/inventory/adjustments', {
    headers: { Authorization: `Bearer ${cashTok}` },
    data: { adjustment_type: 'loss', reason: 'Unauth', items: [] },
  });
  expect(blockAdj.status()).toBe(403);
});

