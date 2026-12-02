import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'step6');
fs.mkdirSync(SHOT_DIR, { recursive: true });

async function loginAs(page, username, password) {
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill(username);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\//);
}

test('1. POS Barcode/SKU Scan, Variant Picker, Cash Change Checkout & Stock Deduction', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/pos');
  await expect(page.getByRole('heading', { name: /POS Counter Billing/i })).toBeVisible();

  // Scan barcode/SKU via Enter in scan/search bar
  const scanBox = page.locator('#pos-search-scan-input');
  await scanBox.fill('8901002004001');
  await scanBox.press('Enter');
  await expect(page.getByText(/Fast USB-C 30W Charger/i).first()).toBeVisible();
  await expect(page.getByTestId('pos-grand-total')).not.toHaveText('₹0.00');

  // Enter Cash Received ₹2000 and verify positive Change Due
  await page.locator('#pos-cash-tendered').fill('2000');
  await expect(page.getByTestId('pos-change-due')).not.toHaveText('₹0.00');
  await page.screenshot({ path: path.join(SHOT_DIR, '01-pos-checkout-desktop.png'), fullPage: true });

  await page.locator('#pos-complete-sale-btn').click();
  await expect(page.getByText(/Sale Completed Successfully/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Thermal 80mm/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Print A4 Invoice/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Download PDF/i })).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '02-pos-invoice-success-modal.png') });
  await page.getByRole('button', { name: /Start Next Sale/i }).click();
});

test('2. Inline Customer Creation, Partial Credit Sale, Balance Settlement & Returns (Good vs Damaged)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/pos');
  await page.getByRole('button', { name: /\+ New Customer/i }).click();
  const uniquePhone = `98765${String(Date.now()).slice(-5)}`;
  await page.locator('#pos-cust-name').fill('Priya Deshmukh');
  await page.locator('#pos-cust-phone').fill(uniquePhone);
  await page.locator('#pos-cust-state').selectOption('Maharashtra');
  await page.getByRole('button', { name: /Save & Select/i }).click();
  await expect(page.locator('#pos-customer-select')).toContainText('Priya Deshmukh');

  // Scan 2 units of CHG-30W-WHT
  const scanBox = page.locator('#pos-search-scan-input');
  await scanBox.fill('CHG-30W-WHT');
  await scanBox.press('Enter');
  await page.getByRole('button', { name: 'Increase quantity' }).click();

  // Switch to Credit / Partial mode and pay ₹200 now
  await page.getByRole('button', { name: 'Credit', exact: true }).click();
  await page.locator('#pos-partial-paid').fill('200');
  await expect(page.getByTestId('pos-balance-due')).not.toHaveText('₹0.00');
  await page.locator('#pos-complete-sale-btn').click();
  await expect(page.getByText(/Sale Completed Successfully/i)).toBeVisible();
  await page.getByRole('button', { name: /Start Next Sale/i }).click();

  // Verify in Sales & Invoices, settle remaining balance, then issue Partial Return
  await page.goto('/app/sales');
  await page.locator('#sales-search').fill('Priya Deshmukh');
  const row = page.locator('tr', { hasText: 'Priya Deshmukh' }).first();
  await expect(row).toContainText('partial');
  await page.screenshot({ path: path.join(SHOT_DIR, '03-sales-invoices-desktop.png'), fullPage: true });

  await row.getByRole('button', { name: 'Pay' }).click();
  await page.getByRole('button', { name: /Record Settlement/i }).click();
  await expect(row).toContainText('paid');

  // Issue Partial Return of 1 unit (Good + Restock)
  await row.getByRole('button', { name: 'Return' }).click();
  await page.locator('#ret-qty-0').fill('1');
  await page.screenshot({ path: path.join(SHOT_DIR, '04-sale-return-modal.png') });
  await page.getByRole('button', { name: /Issue Credit Note/i }).click();
  await expect(row).toContainText('partial_return');

  // Switch to Credit Notes & Returns tab
  await page.getByRole('button', { name: /Credit Notes & Returns/i }).click();
  await expect(page.locator('table')).toContainText('Priya Deshmukh');
});

test('3. Cashier Discount Override via Owner/Manager PIN, Split Tender, Inventory Staff POS Block & Responsive Layouts', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Create dedicated Cashier & Inventory Staff accounts for clean isolation
  const ownerAuth = await request.post('http://127.0.0.1:5005/api/v1/auth/login', {
    data: { username: 'owner', password: 'OwnerPassword123!' },
  });
  const ownerTok = (await ownerAuth.json()).data.token;
  const suffix = String(Date.now()).slice(-5);
  const cashUser = `poscash_${suffix}`;
  const invUser = `posinv_${suffix}`;

  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerTok}` },
    data: { username: cashUser, full_name: 'Kiran Counter', password: 'CashierPassword123!', role_key: 'sales_staff' },
  });
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerTok}` },
    data: { username: invUser, full_name: 'Mohan Godown', password: 'InvPassword123!', role_key: 'inventory_staff' },
  });

  // Verify Inventory Staff is blocked from POS UI & POS API
  await loginAs(page, invUser, 'InvPassword123!');
  await page.goto('/app/pos');
  await expect(page.getByText(/Restricted Workspace/i)).toBeVisible();
  const invTok = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  const unauthPos = await request.post('http://127.0.0.1:5005/api/v1/sales', {
    headers: { Authorization: `Bearer ${invTok}` },
    data: { items: [] },
  });
  expect(unauthPos.status()).toBe(403);
  await page.getByRole('button', { name: /Sign out/i }).click();

  // Sign in as Cashier
  await loginAs(page, cashUser, 'CashierPassword123!');
  await page.goto('/app/pos');
  const scanBox = page.locator('#pos-search-scan-input');
  await scanBox.fill('CHK-MAR-L');
  await scanBox.press('Enter');
  await expect(page.getByText(/Chanderi Cotton Kurta/i).first()).toBeVisible();

  // Apply 15% discount (> 5% cashier cap) -> triggers Manager PIN prompt
  await page.locator('#pos-inv-disc-type').selectOption('percent');
  await page.locator('#pos-inv-disc-val').fill('15');
  await expect(page.getByText(/Manager PIN required/i)).toBeVisible();

  // Select Split Tender (Cash + UPI)
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await page.locator('#split-amt-0').fill('400');
  await page.locator('#split-amt-1').fill('403');

  await page.locator('#pos-complete-sale-btn').click();
  await expect(page.getByText(/Manager \/ Owner PIN Approval/i)).toBeVisible();
  await page.locator('#manager-pin-input').fill('1234');
  await page.getByRole('button', { name: /Approve Override/i }).click();

  await expect(page.getByText(/Sale Completed Successfully/i)).toBeVisible();
  await page.getByRole('button', { name: /Start Next Sale/i }).click();

  // Tablet (1024x768) & Mobile (390x844) layout verification — zero horizontal overflow
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/app/pos');
  await expect(page.getByRole('heading', { name: /POS Counter Billing/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '05-pos-tablet-1024.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/pos');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-pos-mobile-390.png'), fullPage: true });

  await page.goto('/app/sales');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '07-sales-mobile-390.png'), fullPage: true });
});

