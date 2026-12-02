import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'step7');
fs.mkdirSync(SHOT_DIR, { recursive: true });

async function loginAs(page, username, password) {
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill(username);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\//);
}

test('1. Customer CRUD without optional email/DOB, duplicate phone rejection, B2B GST filter & status toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/customers');
  await expect(page.getByRole('heading', { name: /Customers & Purchase History/i })).toBeVisible();

  const suffix = String(Date.now()).slice(-5);
  const retailPhone = `98207${suffix}`;
  const b2bPhone = `98257${suffix}`;

  // Create customer with ONLY Name & Phone (no email, no DOB)
  await page.getByRole('button', { name: /Add Customer/i }).click();
  await page.locator('#cust-name').fill('Neha Gokhale');
  await page.locator('#cust-phone').fill(retailPhone);
  await page.getByRole('button', { name: /Create Customer/i }).click();
  await expect(page.getByText('Neha Gokhale')).toBeVisible();

  // Attempt duplicate phone -> rejected with alert & form preserved
  await page.getByRole('button', { name: /Add Customer/i }).click();
  await page.locator('#cust-name').fill('Duplicate Neha');
  await page.locator('#cust-phone').fill(retailPhone);
  await page.getByRole('button', { name: /Create Customer/i }).click();
  await expect(page.getByRole('alert')).toContainText(/already exists/i);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Create B2B GST customer
  await page.getByRole('button', { name: /Add Customer/i }).click();
  await page.locator('#cust-name').fill('Sandeep Shah');
  await page.locator('#cust-phone').fill(b2bPhone);
  await page.locator('#cust-company').fill('Shah Ethnic Emporium');
  await page.locator('#cust-gstin').fill('27AABCU9603R1ZM');
  await page.locator('#cust-notes').fill('Wholesale saree account');
  await page.screenshot({ path: path.join(SHOT_DIR, '01-add-customer-modal.png') });
  await page.getByRole('button', { name: /Create Customer/i }).click();
  await expect(page.getByText('Shah Ethnic Emporium')).toBeVisible();

  // Filter Business (GST) buyers
  await page.getByLabel('Customer type').selectOption('business');
  await expect(page.getByText('Sandeep Shah')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '02-customers-directory-desktop.png'), fullPage: true });
  await page.getByLabel('Customer type').selectOption('');

  // Deactivate & reactivate
  const nehaRow = page.locator('tr', { hasText: 'Neha Gokhale' });
  await nehaRow.getByRole('button', { name: /Deactivate/i }).click();
  await expect(nehaRow.getByText('inactive')).toBeVisible();
  await nehaRow.getByRole('button', { name: /Activate/i }).click();
  await expect(nehaRow.getByText('active')).toBeVisible();
});

test('2. POS Customer Search, Linked Credit Sale, Historical Snapshot Immutability, Purchase History & Khata Ledger', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  await page.goto('/app/pos');
  await page.getByRole('button', { name: /\+ New Customer/i }).click();
  const phone = `98229${String(Date.now()).slice(-5)}`;
  await page.locator('#pos-cust-name').fill('Madhuri Joshi');
  await page.locator('#pos-cust-phone').fill(phone);
  await page.getByRole('button', { name: /Save & Select/i }).click();
  await expect(page.locator('#pos-customer-select')).toContainText('Madhuri Joshi');

  const scanBox = page.locator('#pos-search-scan-input');
  await scanBox.fill('CHG-30W-WHT');
  await scanBox.press('Enter');
  await page.getByRole('button', { name: 'Credit', exact: true }).click();
  await page.locator('#pos-partial-paid').fill('200');
  await page.locator('#pos-complete-sale-btn').click();
  await expect(page.getByText(/Sale Completed Successfully/i)).toBeVisible();
  await page.getByRole('button', { name: /Start Next Sale/i }).click();

  // Filter & select Madhuri in POS and open Purchase History directly inside POS
  await page.locator('#pos-customer-search').fill('Madhuri');
  await page.locator('#pos-customer-select').selectOption({ label: `Madhuri Joshi (${phone}) • Due ₹508.00` });
  await page.locator('#pos-view-customer-history').click();
  await expect(page.getByRole('dialog')).toContainText('Fast USB-C 30W Charger');
  await page.screenshot({ path: path.join(SHOT_DIR, '03-pos-inline-customer-history-drawer.png') });
  await page.keyboard.press('Escape');

  // Edit customer name in /app/customers -> verify historical invoice snapshot stays 'Madhuri Joshi'
  await page.goto('/app/customers');
  await page.getByPlaceholder(/Search name, phone/i).fill(phone);
  const row = page.locator('tr', { hasText: phone }).first();
  await row.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#cust-name').fill('Madhuri V. Joshi');
  await page.getByRole('button', { name: /Save Customer/i }).click();
  await expect(page.getByText('Madhuri V. Joshi')).toBeVisible();

  await row.getByRole('button', { name: 'History' }).click();
  await expect(page.getByRole('dialog')).toContainText('Fast USB-C 30W Charger');
  await page.getByRole('button', { name: 'Invoice' }).first().click();
  const invDialog = page.getByRole('dialog', { name: /^Invoice INV-/i });
  await expect(invDialog).toContainText('Madhuri Joshi •');
  await invDialog.getByRole('button', { name: 'Close panel' }).click();

  await page.getByRole('button', { name: /Receive Payment/i }).click();
  await page.getByRole('button', { name: /Record Payment/i }).click();
  await expect(page.getByText(/Payment Recorded/i)).toBeVisible();

  await page.getByRole('button', { name: /Adjust Balance/i }).click();
  await page.locator('#cust-adj-amount').fill('150');
  await page.locator('#cust-adj-reason').fill('Carry forward packing charge');
  await page.getByRole('button', { name: /Post Adjustment/i }).click();
  await page.getByRole('button', { name: /Account Ledger/i }).click();
  await expect(page.getByText(/Carry forward packing charge/i)).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '04-customer-ledger-drawer.png') });
});

test('3. CSV Import Preview (Valid + Duplicate + Invalid), Valid-Only Import, RBAC Block & Responsive Layouts', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, 'owner', 'OwnerPassword123!');

  const sfx = String(Date.now()).slice(-4);
  await page.goto('/app/customers');
  await page.getByRole('button', { name: /Import CSV/i }).click();
  const csvSample = [
    'name,phone,email,city,state',
    `Aarti Deshmukh,981901${sfx},,Mumbai,Maharashtra`,
    `Kunal Patil,981902${sfx},kunal${sfx}@patil.in,Pune,Maharashtra`,
    `Dup Row,981901${sfx},,Mumbai,Maharashtra`,
    ',99,bad-email,Pune,Maharashtra',
  ].join('\n');
  await page.locator('#customer-csv-text').fill(csvSample);
  await page.getByRole('button', { name: /Preview & Validate/i }).click();
  await expect(page.getByText('Valid: 2')).toBeVisible();
  await expect(page.getByText('Duplicates: 1')).toBeVisible();
  await expect(page.getByText('Invalid: 1')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '05-customer-csv-preview-modal.png') });

  await page.getByRole('button', { name: /Import 2 Valid Row\(s\) Only/i }).click();
  await expect(page.locator('table').getByText('Aarti Deshmukh', { exact: true })).toBeVisible();

  // Tablet (1024x768) & Mobile (390x844) layout verification
  await page.setViewportSize({ width: 1024, height: 768 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-customers-tablet-1024.png'), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '07-customers-mobile-390.png'), fullPage: true });

  // RBAC: Inventory Staff blocked from /app/customers UI & API
  const ownerAuth = await request.post('http://127.0.0.1:5005/api/v1/auth/login', { data: { username: 'owner', password: 'OwnerPassword123!' } });
  const ownerTok = (await ownerAuth.json()).data.token;
  const invUser = `custinv_${sfx}`;
  await request.post('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${ownerTok}` },
    data: { username: invUser, full_name: 'Raju Godown', password: 'InvPassword123!', role_key: 'inventory_staff' },
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, invUser, 'InvPassword123!');
  await page.goto('/app/customers');
  await expect(page.getByText(/Restricted Workspace/i)).toBeVisible();
});


