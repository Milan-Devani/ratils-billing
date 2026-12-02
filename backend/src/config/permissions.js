'use strict';

// Adapted from Posnic POS role & permission model (AGPL-3.0-only, modified 2026-12-01).
// Enforces default-deny RBAC and strips confidential cost/profit fields for restricted roles.

const { PERMISSION_CATEGORIES, sanitizePermissions } = require('./permission-categories');

const ROLE_KEYS = {
  OWNER: 'owner',
  MANAGER: 'manager',
  SALES_STAFF: 'sales_staff',
  INVENTORY_STAFF: 'inventory_staff',
};

const ROLE_KEY_ALIASES = {
  admin: ROLE_KEYS.OWNER,
  cashier: ROLE_KEYS.SALES_STAFF,
};

function normalizeRoleKey(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return ROLE_KEY_ALIASES[k] || k;
}

const SYSTEM_ROLES = [
  {
    role_key: ROLE_KEYS.OWNER,
    name: 'Owner',
    is_system: true,
    description: 'Full access to all operations, financials, staff, settings, WhatsApp, and backups.',
    permissions: {
      dashboard: { read: true },
      financials: { read: true },
      pos: {
        sell: true,
        price_override: true,
        unrestricted_discount: true,
        below_cost_override: true,
        cancel_invoice: true,
        process_return: true,
        approve_restricted: true,
      },
      sales: { read: true, write: true, cancel: true },
      products: { read: true, write: true, archive: true },
      categories: { read: true, write: true, delete: true },
      barcodes: { read: true, generate: true, print: true },
      inventory: { read: true, adjust: true },
      purchases: { read: true, write: true },
      suppliers: { read: true, write: true },
      customers: { read: true, write: true },
      expenses: { read: true, write: true, delete: true },
      reports: { read: true, export: true },
      whatsapp: { read: true, send: true, configure: true },
      staff: { read: true, write: true },
      settings: { read: true, write: true },
      backups: { read: true, export: true, restore: true },
    },
  },
  {
    role_key: ROLE_KEYS.MANAGER,
    name: 'Manager',
    is_system: true,
    description: 'Manages products, inventory, purchases, invoices, expenses, reports, and counter approvals.',
    permissions: {
      dashboard: { read: true },
      financials: { read: true },
      pos: {
        sell: true,
        price_override: true,
        unrestricted_discount: false,
        below_cost_override: true,
        cancel_invoice: true,
        process_return: true,
        approve_restricted: true,
      },
      sales: { read: true, write: true, cancel: true },
      products: { read: true, write: true, archive: true },
      categories: { read: true, write: true, delete: true },
      barcodes: { read: true, generate: true, print: true },
      inventory: { read: true, adjust: true },
      purchases: { read: true, write: true },
      suppliers: { read: true, write: true },
      customers: { read: true, write: true },
      expenses: { read: true, write: true, delete: false },
      reports: { read: true, export: true },
      whatsapp: { read: true, send: true, configure: false },
      staff: { read: false, write: false },
      settings: { read: true, write: false },
      backups: { read: false, export: false, restore: false },
    },
  },
  {
    role_key: ROLE_KEYS.SALES_STAFF,
    name: 'Cashier / Sales Staff',
    is_system: true,
    description: 'POS billing, barcode scanning, product lookup, and customer selection/creation only. No costs or profits.',
    permissions: {
      dashboard: { read: false },
      financials: { read: false },
      pos: {
        sell: true,
        price_override: false,
        unrestricted_discount: false,
        below_cost_override: false,
        cancel_invoice: false,
        process_return: false,
        approve_restricted: false,
      },
      sales: { read: true, write: true, cancel: false },
      products: { read: true, write: false, archive: false },
      categories: { read: true, write: false, delete: false },
      barcodes: { read: true, generate: false, print: true },
      inventory: { read: false, adjust: false },
      purchases: { read: false, write: false },
      suppliers: { read: false, write: false },
      customers: { read: true, write: true },
      expenses: { read: false, write: false, delete: false },
      reports: { read: false, export: false },
      whatsapp: { read: false, send: true, configure: false },
      staff: { read: false, write: false },
      settings: { read: false, write: false },
      backups: { read: false, export: false, restore: false },
    },
  },
  {
    role_key: ROLE_KEYS.INVENTORY_STAFF,
    name: 'Inventory Staff',
    is_system: true,
    description: 'Manages catalogue, variants, barcodes, stock adjustments, suppliers, and inward purchase bills. No POS or profit reports.',
    permissions: {
      dashboard: { read: false },
      financials: { read: false },
      pos: {
        sell: false,
        price_override: false,
        unrestricted_discount: false,
        below_cost_override: false,
        cancel_invoice: false,
        process_return: false,
        approve_restricted: false,
      },
      sales: { read: false, write: false, cancel: false },
      products: { read: true, write: true, archive: false },
      categories: { read: true, write: true, delete: false },
      barcodes: { read: true, generate: true, print: true },
      inventory: { read: true, adjust: true },
      purchases: { read: true, write: true },
      suppliers: { read: true, write: true },
      customers: { read: false, write: false },
      expenses: { read: false, write: false, delete: false },
      reports: { read: false, export: false },
      whatsapp: { read: false, send: false, configure: false },
      staff: { read: false, write: false },
      settings: { read: false, write: false },
      backups: { read: false, export: false, restore: false },
    },
  },
];

function resolvePermissions(rolePermissions = {}, overrides = {}) {
  const result = {};
  const modules = new Set([
    ...Object.keys(rolePermissions || {}),
    ...Object.keys(overrides || {}),
  ]);
  for (const mod of modules) {
    const base = rolePermissions?.[mod] && typeof rolePermissions[mod] === 'object' ? rolePermissions[mod] : {};
    const over = overrides?.[mod] && typeof overrides[mod] === 'object' ? overrides[mod] : {};
    result[mod] = { ...base };
    for (const [k, v] of Object.entries(over)) {
      if (typeof v === 'boolean') result[mod][k] = v;
    }
  }
  return result;
}

function hasPermission(user, moduleName, action) {
  if (!user || !user.is_active) return false;
  if (user.role_key === ROLE_KEYS.OWNER) return true;
  return user.permissions?.[moduleName]?.[action] === true;
}

function canViewFinancials(user) {
  return hasPermission(user, 'financials', 'read');
}

const SENSITIVE_FINANCIAL_KEYS = new Set([
  'purchase_price',
  'weighted_avg_cost',
  'unit_cost',
  'unit_cost_at_sale',
  'line_cost_total',
  'total_historical_cost',
  'historicalCostTotal',
  'unitCostAtSale',
  'lineCostTotal',
  'restocked_cost_reversal',
  'gross_profit',
  'net_profit',
  'margin_percent',
  'cost_valuation',
  'old_purchase_price',
  'new_purchase_price',
]);

function stripFinancialFields(value, user) {
  if (canViewFinancials(user)) return value;
  if (Array.isArray(value)) return value.map((item) => stripFinancialFields(item, user));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const cleaned = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_FINANCIAL_KEYS.has(key)) continue;
    cleaned[key] = stripFinancialFields(val, user);
  }
  return cleaned;
}

module.exports = {
  ROLE_KEYS,
  ROLE_KEY_ALIASES,
  normalizeRoleKey,
  PERMISSION_CATEGORIES,
  sanitizePermissions,
  SYSTEM_ROLES,
  resolvePermissions,
  hasPermission,
  canViewFinancials,
  stripFinancialFields,
};
