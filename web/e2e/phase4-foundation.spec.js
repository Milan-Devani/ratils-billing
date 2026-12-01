import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '..', 'docs', 'screenshots', 'phase4');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test('1. Public Homepage renders cleanly across Desktop & Mobile with zero horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fast barcode billing');
  await expect(page.getByText('Kaveri Silk & General Emporium').first()).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-homepage-desktop.png'), fullPage: true });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-homepage-mobile.png') });
});

test('2. Login validates inputs, preserves input on failure, signs in Owner & loads live Dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');

  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page.getByText(/Enter your username/i)).toBeVisible();

  await page.getByLabel(/Username/i).fill('owner');
  await page.getByLabel(/^Password/i).fill('WrongPass999');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page.getByRole('alert')).toContainText(/Invalid username or password/i);
  await expect(page.getByLabel(/Username/i)).toHaveValue('owner');
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-login-validation-desktop.png') });

  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await expect(page.getByRole('heading', { name: /Shop Business Dashboard/i })).toBeVisible();
  await expect(page.getByText('Chanderi Cotton Kurta').first()).toBeVisible();
  await expect(page.getByText('Next: Priya Kulkarni')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-dashboard-owner-desktop.png'), fullPage: true });

  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByText(/2 bills/)).toBeVisible();

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-dashboard-tablet.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-dashboard-mobile.png') });
  await page.getByRole('button', { name: /Open navigation menu/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-mobile-nav-drawer.png') });
});

test('3. UI Design System interactive states & Manager PIN modal work against live API', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/login');
  await page.getByLabel(/Username/i).fill('owner');
  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);

  await page.goto('/app/design-system');
  await expect(page.getByRole('heading', { name: /Bazaar Ledger — UI Design System/i })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-design-system-desktop.png'), fullPage: true });

  await page.getByRole('button', { name: 'Empty', exact: true }).click();
  await expect(page.getByText(/No records match your filters/i)).toBeVisible();
  await page.getByRole('button', { name: 'Error', exact: true }).click();
  await expect(page.getByText(/Sample network timeout/i)).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByText('KRT-MAR-XL')).toBeVisible();

  await page.getByRole('button', { name: /Test Manager PIN/i }).click();
  await page.getByLabel(/Manager \/ Owner PIN/i).fill('1234');
  await page.getByRole('button', { name: /Verify & Approve/i }).click();
  await expect(page.getByText(/Manager PIN Verified/i)).toBeVisible();
});

test('4. Sales Staff RBAC hides unauthorized navigation & guards restricted routes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/login');
  await page.getByLabel(/Username/i).fill('cashier1');
  await page.getByLabel(/^Password/i).fill('CashierPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();

  await expect(page).toHaveURL(/\/app\/pos/);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-sales-staff-rbac-desktop.png') });

  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByText('POS / New Sale')).toBeVisible();
  await expect(nav.getByText('Products')).toBeVisible();
  await expect(nav.getByText('Customers')).toBeVisible();
  await expect(nav.getByText('Staff and Permissions')).toHaveCount(0);
  await expect(nav.getByText('Settings')).toHaveCount(0);
  await expect(nav.getByText('Reports')).toHaveCount(0);

  await page.goto('/app/dashboard');
  await expect(page.getByRole('heading', { name: /Restricted Workspace/i })).toBeVisible();
});


test('5. Reduced motion, sidebar rail collapse & Ctrl+K quick navigation work cleanly', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Fast barcode billing');

  await page.goto('/login');
  await page.getByLabel(/Username/i).fill('owner');
  await page.getByLabel(/^Password/i).fill('OwnerPassword123!');
  await page.getByRole('button', { name: /Open Counter Session/i }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);

  // Collapse & expand sidebar rail
  await page.getByRole('button', { name: /Collapse sidebar/i }).click();
  await expect(page.getByRole('button', { name: /Expand sidebar/i })).toBeVisible();
  await page.getByRole('button', { name: /Expand sidebar/i }).click();

  // Ctrl+K Quick Jump opens command modal and navigates to Products
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog')).toContainText('Quick Navigation');
  await page.getByPlaceholder(/Search POS, New Sale/i).fill('Products');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/products/);
  await expect(page.getByRole('heading', { name: /Products, Variants & Barcodes/i })).toBeVisible();
});

