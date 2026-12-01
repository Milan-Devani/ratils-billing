import {
  LayoutDashboard,
  ScanBarcode,
  ReceiptIndianRupee,
  Package,
  Tags,
  Boxes,
  Truck,
  Building2,
  Users,
  Wallet,
  BarChart3,
  ShieldCheck,
  Settings,
  Palette,
} from 'lucide-react';

export const MAIN_NAVIGATION = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    path: '/app/dashboard',
    icon: LayoutDashboard,
    module: 'dashboard',
    action: 'read',
    group: 'Overview',
    aliases: ['overview', 'today sales', 'profit', 'summary', 'home'],
    phase: 4,
  },
  {
    key: 'pos',
    label: 'POS / New Sale',
    path: '/app/pos',
    icon: ScanBarcode,
    module: 'pos',
    action: 'sell',
    group: 'Counter & Billing',
    aliases: ['new bill', 'checkout', 'barcode scan', 'cash counter', 'billing'],
    phase: 5,
    primaryCta: true,
  },
  {
    key: 'sales',
    label: 'Sales and Invoices',
    path: '/app/sales',
    icon: ReceiptIndianRupee,
    module: 'sales',
    action: 'read',
    group: 'Counter & Billing',
    aliases: ['bills', 'invoices', 'returns', 'credit notes', 'receipts'],
    phase: 5,
  },
  {
    key: 'products',
    label: 'Products',
    path: '/app/products',
    icon: Package,
    module: 'products',
    action: 'read',
    group: 'Catalogue & Stock',
    aliases: ['items', 'variants', 'sku', 'barcodes', 'labels', 'catalogue'],
    phase: 5,
  },
  {
    key: 'categories',
    label: 'Categories and Attributes',
    path: '/app/categories',
    icon: Tags,
    module: 'categories',
    action: 'read',
    group: 'Catalogue & Stock',
    aliases: ['size', 'color', 'shade', 'custom attributes', 'departments'],
    phase: 5,
  },
  {
    key: 'inventory',
    label: 'Inventory',
    path: '/app/inventory',
    icon: Boxes,
    module: 'inventory',
    action: 'read',
    group: 'Catalogue & Stock',
    aliases: ['stock', 'low stock', 'damaged', 'stock movements', 'valuation'],
    phase: 5,
  },
  {
    key: 'purchases',
    label: 'Purchases',
    path: '/app/purchases',
    icon: Truck,
    module: 'purchases',
    action: 'read',
    group: 'Procurement & Parties',
    aliases: ['supplier bills', 'inward stock', 'grn', 'purchase return'],
    phase: 5,
  },
  {
    key: 'suppliers',
    label: 'Suppliers',
    path: '/app/suppliers',
    icon: Building2,
    module: 'suppliers',
    action: 'read',
    group: 'Procurement & Parties',
    aliases: ['vendors', 'wholesalers', 'payables', 'distributor'],
    phase: 5,
  },
  {
    key: 'customers',
    label: 'Customers',
    path: '/app/customers',
    icon: Users,
    module: 'customers',
    action: 'read',
    group: 'Procurement & Parties',
    aliases: ['khata', 'credit balance', 'birthdays', 'buyers'],
    phase: 5,
  },
  {
    key: 'expenses',
    label: 'Expenses',
    path: '/app/expenses',
    icon: Wallet,
    module: 'expenses',
    action: 'read',
    group: 'Finance & Admin',
    aliases: ['rent', 'electricity', 'petty cash', 'vouchers'],
    phase: 6,
  },
  {
    key: 'reports',
    label: 'Reports',
    path: '/app/reports',
    icon: BarChart3,
    module: 'reports',
    action: 'read',
    group: 'Finance & Admin',
    aliases: ['gst', 'gstr1', 'gstr3b', 'profit report', 'excel export', 'pdf'],
    phase: 6,
  },
  {
    key: 'staff',
    label: 'Staff and Permissions',
    path: '/app/staff',
    icon: ShieldCheck,
    module: 'staff',
    action: 'read',
    group: 'Finance & Admin',
    aliases: ['users', 'roles', 'manager pin', 'audit logs', 'cashier'],
    phase: 6,
  },
  {
    key: 'settings',
    label: 'Settings',
    path: '/app/settings',
    icon: Settings,
    module: 'settings',
    action: 'read',
    group: 'Finance & Admin',
    aliases: ['gstin', 'logo', 'whatsapp', 'backup', 'restore', 'invoice design'],
    phase: 6,
  },
];

export const DESIGN_SYSTEM_NAV = {
  key: 'design-system',
  label: 'UI Design System',
  path: '/app/design-system',
  icon: Palette,
  aliases: ['components', 'tokens', 'buttons', 'tables', 'modals'],
};

export function hasUserPermission(user, moduleName, action) {
  if (!user) return false;
  if (user.role_key === 'owner') return true;
  return user.permissions?.[moduleName]?.[action] === true;
}

export function getAuthorizedNavItems(user) {
  if (!user) return [];
  return MAIN_NAVIGATION.filter((item) => hasUserPermission(user, item.module, item.action));
}

export function getDefaultAppRoute(user) {
  if (!user) return '/login';
  if (hasUserPermission(user, 'dashboard', 'read')) return '/app/dashboard';
  if (hasUserPermission(user, 'pos', 'sell')) return '/app/pos';
  const first = getAuthorizedNavItems(user)[0];
  return first ? first.path : '/login';
}
