import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'step3');
fs.mkdirSync(SHOT_DIR, { recursive: true });

test('1. Login (email/username), invalid credentials, session persistence, protected routes & logout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Unauthenticated access to protected route redirects to /login
  await page.goto('/app/staff');
  await expect(page).toHaveURL(/\/login/);
  await page.screenshot({ path: path.join(SHOT_DIR, '01-login-page-desktop.png') });

  // Invalid credentials rejected while preserving user input
  await page.getByLabel(/Email, Username, or Mobile/i).fill('owner@shop.local');
  await page.getByLabel(/^Password/i).fill('WrongPassword999');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Invalid username or password/i);
  await expect(page.getByLabel(/Email, Username, or Mobile/i)).toHaveValue('owner@shop.local');

  // Owner email + password login succeeds, returns to requested /app/staff route, and restores across reload
  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/staff/);

  await page.reload();
  await expect(page).toHaveURL(/\/app\/staff/);
  await expect(page.getByRole('heading', { name: /Staff, Roles & Access Control/i })).toBeVisible();

  // Session expiration handling: tampered/expired token gracefully clears session and redirects to /login
  await page.evaluate(() => {
    localStorage.setItem('vyapardesk_token', 'expired.invalid.token');
    document.cookie = 'pos_token=expired.invalid.token; path=/';
  });
  await page.goto('/app/staff');
  await expect(page).toHaveURL(/\/login/);
});

test('2. Staff CRUD, Profile Drawer, Password Reset, Deactivation & Mobile Responsiveness', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill('owner');
  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);

  await page.goto('/app/staff');
  await expect(page.getByRole('heading', { name: /Staff, Roles & Access Control/i })).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '02-staff-directory-desktop.png'), fullPage: true });

  // Create new Inventory Staff member
  await page.getByRole('button', { name: /Add Staff Member/i }).click();
  await page.getByLabel(/Full Name/i).fill('Vikram Godown');
  await page.getByLabel(/^Username/i).fill('vikram_inv');
  await page.getByLabel(/Email Address/i).fill('vikram@kaveri.in');
  await page.getByLabel(/Mobile Phone/i).fill('9898112233');
  await page.getByLabel(/Assigned Role/i).selectOption({ label: 'Inventory Staff' });
  await page.getByLabel(/Initial Password/i).fill('VikramPass123!');
  await page.screenshot({ path: path.join(SHOT_DIR, '03-add-staff-modal-desktop.png') });
  await page.getByRole('button', { name: /Create Staff Account/i }).click();

  await expect(page.getByText('Vikram Godown')).toBeVisible();

  // Open Staff Detail Drawer & verify metadata
  const vikramRow = page.locator('tr', { hasText: 'Vikram Godown' });
  await vikramRow.getByRole('button', { name: /View/i }).click();
  await expect(page.getByRole('dialog', { name: /Vikram Godown/i })).toBeVisible();
  await expect(page.getByText('vikram@kaveri.in / 9898112233')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '04-staff-detail-drawer.png') });
  await page.keyboard.press('Escape');

  // Edit staff details
  await vikramRow.getByRole('button', { name: /Edit/i }).click();
  await page.getByLabel(/Full Name/i).fill('Vikram Stock Lead');
  await page.getByRole('button', { name: /Save Changes/i }).click();
  await expect(page.getByText('Vikram Stock Lead')).toBeVisible();

  // Admin Reset Staff Password modal
  const updatedRow = page.locator('tr', { hasText: 'Vikram Stock Lead' });
  await updatedRow.getByRole('button', { name: /Reset PW/i }).click();
  await page.getByLabel(/Temporary Password/i).fill('VikramNewPass123!');
  await page.getByRole('button', { name: /Reset Credentials/i }).click();
  await expect(page.getByText(/Credentials Reset & Sessions Revoked/i)).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '05-staff-reset-password-modal.png') });
  await page.getByRole('button', { name: 'Done' }).click();

  // Deactivate staff member & verify mobile layout
  await updatedRow.getByRole('button', { name: /Deactivate/i }).click();
  await page.getByRole('button', { name: /Deactivate Account/i }).click();
  await expect(updatedRow.getByText('Inactive')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(hasOverflow).toBe(false);
  await page.screenshot({ path: path.join(SHOT_DIR, '06-staff-mobile-view.png') });
});

test('3. Disabled account block, unauthorized API rejection, Role & Permission Matrix & Audit Trail', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Disabled account (vikram_inv deactivated in Test 2) cannot sign in
  await page.goto('/login');
  await page.getByLabel(/Email, Username, or Mobile/i).fill('vikram_inv');
  await page.getByLabel(/^Password/i).fill('VikramNewPass123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page.getByRole('alert')).toContainText(/inactive/i);

  // Cashier login + direct unauthorized API call blocked with 403
  await page.getByLabel(/Email, Username, or Mobile/i).fill('cashier1');
  await page.getByLabel(/^Password/i).fill('CashierPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/pos/);

  const cashierToken = await page.evaluate(() => localStorage.getItem('vyapardesk_token'));
  const unauthStaffApi = await request.get('http://127.0.0.1:5005/api/v1/staff', {
    headers: { Authorization: `Bearer ${cashierToken}` },
  });
  expect(unauthStaffApi.status()).toBe(403);

  const unauthProfitApi = await request.get('http://127.0.0.1:5005/api/v1/reports/profit', {
    headers: { Authorization: `Bearer ${cashierToken}` },
  });
  expect(unauthProfitApi.status()).toBe(403);

  // Sign out Cashier cleanly
  await page.getByRole('button', { name: /Sign out/i }).click();
  await expect(page).toHaveURL(/\/login/);

  // Sign in as Owner -> configure Roles & 14-Category Permission Matrix + inspect Audit Trail
  await page.getByLabel(/Email, Username, or Mobile/i).fill('owner');
  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await page.goto('/app/staff?tab=roles');

  await expect(page.getByText('Shop Roles')).toBeVisible();
  await expect(page.getByText('Inventory Staff')).toBeVisible();
  await page.getByRole('button', { name: /Inventory Staff/i }).click();
  await expect(page.getByText('Inventory Staff — Permission Matrix')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '07-roles-permission-matrix-desktop.png'), fullPage: true });

  // Toggle Dashboard Access on Inventory Staff and Save
  const dashCheckbox = page.locator('label', { hasText: 'View business dashboard' }).locator('input[type="checkbox"]');
  await dashCheckbox.check();
  await page.getByRole('button', { name: /Save Permissions/i }).click();
  await expect(page.getByText(/Permissions Saved/i)).toBeVisible();

  // Create a custom role
  await page.getByRole('button', { name: /New Role/i }).click();
  await page.getByLabel(/Role Name/i).fill('Floor Supervisor');
  await page.getByLabel(/Description/i).fill('Handles floor billing & customer returns');
  await page.getByRole('button', { name: /Create Role/i }).click();
  await expect(page.getByText('Floor Supervisor — Permission Matrix')).toBeVisible();

  // Inspect Security Audit Trail tab
  await page.getByRole('tab', { name: /Security Audit Trail/i }).click();
  await expect(page.getByText('ROLE_CREATED')).toBeVisible();
  await page.screenshot({ path: path.join(SHOT_DIR, '08-security-audit-trail-desktop.png'), fullPage: true });
});

test('4. Forgot Password & Single-Use Token Password Reset UI flow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.goto('/login');
  await page.getByRole('link', { name: /Forgot password\?/i }).click();
  await expect(page).toHaveURL(/\/forgot-password/);

  await page.getByLabel(/Email, Username, or Mobile/i).fill('cashier1');
  await page.screenshot({ path: path.join(SHOT_DIR, '09-forgot-password-desktop.png') });
  await page.getByRole('button', { name: /Request Password Reset/i }).click();

  await expect(page.getByText(/Recovery Request Recorded/i)).toBeVisible();
  await page.getByRole('button', { name: /Continue to Reset Password/i }).click();
  await expect(page).toHaveURL(/\/reset-password\?token=/);

  await page.getByLabel(/^New Password/i).fill('CashierReset999!');
  await page.getByLabel(/Confirm New Password/i).fill('CashierReset999!');
  await page.screenshot({ path: path.join(SHOT_DIR, '10-reset-password-desktop.png') });
  await page.getByRole('button', { name: /Save New Password/i }).click();

  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(/Email, Username, or Mobile/i).fill('cashier1');
  await page.getByLabel(/^Password/i).fill('CashierReset999!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/pos/);
});

