'use strict';

// Canonical 14 Retail Permission Categories exposed to Role & Permission Management UI and enforced on API routes.
const g = (module, action, label) => ({ module, action, label });

const PERMISSION_CATEGORIES = [
  {
    key: 'dashboard',
    label: 'Dashboard Access',
    description: 'View shop KPIs, period sales strip, and trend charts.',
    grants: [g('dashboard', 'read', 'View business dashboard')],
  },
  {
    key: 'products',
    label: 'Product Management',
    description: 'Browse, create, edit, import/export, and archive products & SKUs.',
    grants: [
      g('products', 'read', 'View products & selling prices'),
      g('products', 'write', 'Add, edit & import products'),
      g('products', 'archive', 'Archive / retire products'),
    ],
  },
  {
    key: 'categories_variants',
    label: 'Category & Variant Management',
    description: 'Manage departments, size/color/shade/weight attributes, and variant axes.',
    grants: [
      g('categories', 'read', 'View categories & attributes'),
      g('categories', 'write', 'Create & edit categories/attributes'),
      g('categories', 'delete', 'Delete unused categories'),
    ],
  },
  {
    key: 'barcodes',
    label: 'Barcode Management',
    description: 'Scan lookups, Code 128 barcode generation, and sticker sheet printing.',
    grants: [
      g('barcodes', 'read', 'Scan & preview barcodes'),
      g('barcodes', 'generate', 'Generate Code 128 barcodes'),
      g('barcodes', 'print', 'Print single & bulk barcode labels'),
    ],
  },
  {
    key: 'purchases',
    label: 'Purchase Management',
    description: 'Record supplier inward bills, input GST, and purchase returns.',
    grants: [
      g('purchases', 'read', 'View purchase bills'),
      g('purchases', 'write', 'Create purchases & debit notes'),
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory Management',
    description: 'Inspect stock movement ledger and post damaged/manual recounts.',
    grants: [
      g('inventory', 'read', 'View stock levels & ledger'),
      g('inventory', 'adjust', 'Record stock adjustments & write-offs'),
    ],
  },
  {
    key: 'pos_billing',
    label: 'POS Billing & Invoices',
    description: 'Counter checkout, receipt printing, balance collection, returns & cancellations.',
    grants: [
      g('pos', 'sell', 'Create POS bills & collect payments'),
      g('sales', 'read', 'View sales & print invoices'),
      g('sales', 'write', 'Record invoice balance payments'),
      g('pos', 'process_return', 'Issue sales returns & credit notes'),
      g('pos', 'cancel_invoice', 'Cancel completed invoices'),
      g('sales', 'cancel', 'Authorize invoice cancellation'),
    ],
  },
  {
    key: 'discounts_overrides',
    label: 'Discounts & Price Overrides',
    description: 'Edit counter unit prices, exceed staff discount cap, below-cost & Manager PIN approvals.',
    grants: [
      g('pos', 'price_override', 'Override selling price on POS'),
      g('pos', 'unrestricted_discount', 'Apply unrestricted discounts'),
      g('pos', 'below_cost_override', 'Allow below-cost sale override'),
      g('pos', 'approve_restricted', 'Approve restricted actions via Manager PIN'),
    ],
  },
  {
    key: 'customers',
    label: 'Customer Management',
    description: 'Customer directory, khata balances, and birthday tracking.',
    grants: [
      g('customers', 'read', 'View customers & khata balances'),
      g('customers', 'write', 'Add & edit customers'),
      g('whatsapp', 'send', 'Send WhatsApp invoices & wishes'),
    ],
  },
  {
    key: 'suppliers',
    label: 'Supplier Management',
    description: 'Vendor directory, GSTIN records, and supplier payable settlements.',
    grants: [
      g('suppliers', 'read', 'View suppliers & payables'),
      g('suppliers', 'write', 'Add, edit & pay suppliers'),
    ],
  },
  {
    key: 'reports_profit',
    label: 'Reports & Profit Information',
    description: 'Business/GST reports and confidential purchase-cost & profit visibility.',
    grants: [
      g('reports', 'read', 'View business & GST reports'),
      g('reports', 'export', 'Export PDF, Excel & GSTR-1 files'),
      g('financials', 'read', 'View purchase costs, margins & profit'),
    ],
  },
  {
    key: 'expenses',
    label: 'Expense Management',
    description: 'Record rent, electricity, salary, and petty-cash vouchers.',
    grants: [
      g('expenses', 'read', 'View shop expenses'),
      g('expenses', 'write', 'Add & edit expenses'),
      g('expenses', 'delete', 'Delete expense entries'),
    ],
  },
  {
    key: 'staff_roles',
    label: 'Staff & Role Management',
    description: 'Manage staff accounts, statuses, password resets, roles & audit logs.',
    grants: [
      g('staff', 'read', 'View staff directory, roles & audit logs'),
      g('staff', 'write', 'Add, edit, activate/deactivate & reset staff'),
    ],
  },
  {
    key: 'settings',
    label: 'Shop Settings & Integrations',
    description: 'Shop profile, GSTIN, invoice/barcode templates, and WhatsApp Cloud API.',
    grants: [
      g('settings', 'read', 'View shop settings'),
      g('settings', 'write', 'Update shop & tax settings'),
      g('whatsapp', 'read', 'View WhatsApp delivery logs'),
      g('whatsapp', 'configure', 'Configure WhatsApp API & templates'),
    ],
  },
];

function sanitizePermissions(input = {}) {
  const clean = {};
  for (const cat of PERMISSION_CATEGORIES) {
    for (const item of cat.grants) {
      if (!clean[item.module]) clean[item.module] = {};
      clean[item.module][item.action] = Boolean(input?.[item.module]?.[item.action]);
    }
  }
  if (input?.backups && typeof input.backups === 'object') {
    clean.backups = {
      read: Boolean(input.backups.read),
      export: Boolean(input.backups.export),
      restore: Boolean(input.backups.restore),
    };
  }
  return clean;
}

module.exports = { PERMISSION_CATEGORIES, sanitizePermissions };
