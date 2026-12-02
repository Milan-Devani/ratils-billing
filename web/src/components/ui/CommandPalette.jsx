import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Search, ArrowRight, UserPlus, Shield, FileClock, UserCog, PackagePlus, Barcode, Layers, Truck, AlertTriangle, History } from 'lucide-react';
import { Modal } from './Modal';
import { Input } from './Input';
import { setCommandPaletteOpen, setAccountModalOpen } from '../../store/uiSlice';
import { getAuthorizedNavItems, hasUserPermission, DESIGN_SYSTEM_NAV } from '../../config/navigation';

export function CommandPalette() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const open = useSelector((state) => state.ui.commandPaletteOpen);
  const user = useSelector((state) => state.auth.user);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        dispatch(setCommandPaletteOpen(!open));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatch, open]);

  const items = useMemo(() => {
    const extra = [
      { key: 'my-profile', label: 'My Profile & Change Password', icon: UserCog, onRun: () => dispatch(setAccountModalOpen(true)), aliases: ['account', 'password', 'pin', 'profile'] },
    ];
    if (hasUserPermission(user, 'pos', 'sell')) {
      extra.push({ key: 'new-pos-sale', label: 'New Sale / Counter Billing', path: '/app/pos', icon: Barcode, aliases: ['create invoice', 'new bill', 'pos checkout', 'scan item'] });
    }
    if (hasUserPermission(user, 'sales', 'read')) {
      extra.push({ key: 'sales-returns-tab', label: 'Sales Returns & Credit Notes', path: '/app/sales?tab=returns', icon: History, aliases: ['credit note', 'refund', 'return item', 'cancel invoice'] });
    }
    if (hasUserPermission(user, 'customers', 'write')) {
      extra.push(
        { key: 'add-customer', label: 'Add Customer', path: '/app/customers?action=new-customer', icon: UserPlus, aliases: ['new customer', 'create buyer', 'add khata customer', 'gst customer'] },
        { key: 'import-customers-csv', label: 'Import Customers CSV', path: '/app/customers?action=csv-import', icon: Layers, aliases: ['csv import customers', 'bulk upload customers'] }
      );
    }
    if (hasUserPermission(user, 'products', 'write')) {
      extra.push({ key: 'add-product', label: 'Add New Product', path: '/app/products?action=new-product', icon: PackagePlus, aliases: ['create product', 'new item', 'add sku'] });
    }
    if (hasUserPermission(user, 'purchases', 'write')) {
      extra.push({ key: 'new-purchase', label: 'New Purchase Order / Bill', path: '/app/purchases?action=new-po', icon: Truck, aliases: ['create purchase', 'new po', 'inward stock', 'receive stock'] });
    }
    if (hasUserPermission(user, 'inventory', 'read')) {
      extra.push(
        { key: 'stock-movements', label: 'Stock Movement History', path: '/app/inventory?tab=movements', icon: History, aliases: ['stock ledger', 'grn history', 'adjustments'] },
        { key: 'low-stock-report', label: 'Low-Stock & Reorder Report', path: '/app/inventory?tab=low-stock', icon: AlertTriangle, aliases: ['out of stock', 'reorder alert', 'minimum stock'] }
      );
    }
    if (hasUserPermission(user, 'products', 'read')) {
      extra.push(
        { key: 'variant-matrix', label: 'Variant Management', path: '/app/products?tab=variants', icon: Layers, aliases: ['variants', 'sizes', 'colors', 'skus'] },
        { key: 'barcode-studio', label: 'Barcode & Label Printing Studio', path: '/app/barcodes', icon: Barcode, aliases: ['print labels', 'code 128', 'stickers', 'scan lookup'] }
      );
    }
    if (hasUserPermission(user, 'staff', 'write')) {
      extra.push({ key: 'add-staff', label: 'Add Staff Member', path: '/app/staff?action=new-staff', icon: UserPlus, aliases: ['new staff', 'create user', 'add cashier', 'add inventory staff'] });
    }
    if (hasUserPermission(user, 'staff', 'read')) {
      extra.push(
        { key: 'roles-matrix', label: 'Roles & Permission Matrix', path: '/app/staff?tab=roles', icon: Shield, aliases: ['permissions', 'rbac', 'roles', 'access control'] },
        { key: 'security-audit', label: 'Security Audit Logs', path: '/app/staff?tab=audit', icon: FileClock, aliases: ['audit trail', 'activity logs', 'login history'] }
      );
    }
    const authorized = [...getAuthorizedNavItems(user), ...extra, DESIGN_SYSTEM_NAV];
    const q = query.trim().toLowerCase();
    if (!q) return authorized;
    return authorized.filter(
      (item) => item.label.toLowerCase().includes(q) || (item.aliases || []).some((a) => a.toLowerCase().includes(q))
    );
  }, [user, query, dispatch]);

  const handleSelect = (item) => {
    dispatch(setCommandPaletteOpen(false));
    setQuery('');
    if (item.onRun) item.onRun();
    else if (item.path) navigate(item.path);
  };

  return (
    <Modal
      open={open}
      onClose={() => dispatch(setCommandPaletteOpen(false))}
      title="Quick Navigation"
      description="Jump to any authorized POS screen or setting (Ctrl + K)"
      size="md"
    >
      <div className="space-y-3">
        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && items[0]) {
              e.preventDefault();
              handleSelect(items[0]);
            }
          }}
          leftIcon={Search}
          placeholder="Search POS, New Sale, Products, Stock, Khata, GST..."
        />

        <div className="max-h-72 divide-y divide-[#E5E2DC] overflow-y-auto rounded-lg border border-[#E5E2DC]">
          {items.length === 0 ? (
            <p className="p-4 text-center text-xs text-[#525866]">No matching destination for "{query}".</p>
          ) : (
            items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className="flex w-full min-h-11 items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-[#F8F7F4] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 font-medium text-[#14181F]">
                    <Icon className="h-4 w-4 text-[#0F6B4E]" />
                    <span>{item.label}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#6E7687]" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
