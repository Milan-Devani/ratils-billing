import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { restoreSession } from './store/authSlice';
import { getDefaultAppRoute } from './config/navigation';
import { AppShell } from './components/layout/AppShell';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { ToastViewport } from './components/ui/States';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { ModuleFoundationPage } from './pages/ModuleFoundationPage';
import { StaffPage } from './pages/staff/StaffPage';
import { ProductsPage } from './pages/catalog/ProductsPage';
import { CategoriesPage } from './pages/catalog/CategoriesPage';

const MODULE_ROUTES = [
  ['pos', 'pos', 'sell', 5, 'POS / New Sale', 'Fast barcode checkout, variant picker, split tenders, and thermal receipts.', '/settings/lookups', ''],
  ['sales', 'sales', 'read', 5, 'Sales and Invoices', 'Invoice history, partial payments, cancellations, and credit notes.', '/sales', 'Recorded Invoices'],
  ['inventory', 'inventory', 'read', 5, 'Inventory & Stock Ledger', 'Immutable variant stock movements, damaged write-offs, and valuation.', '/inventory/movements', 'Stock Movements'],
  ['purchases', 'purchases', 'read', 5, 'Purchases', 'Supplier bills, inward stock, weighted-average cost, and returns.', '/purchases', 'Purchase Bills'],
  ['suppliers', 'suppliers', 'read', 5, 'Suppliers', 'Vendor directory, GSTINs, purchase history, and payable balances.', '/suppliers', 'Active Suppliers'],
  ['customers', 'customers', 'read', 5, 'Customers & Khata', 'Customer spending history, credit ledger, birthdays, and WhatsApp opt-in.', '/customers', 'Active Customers'],
  ['expenses', 'expenses', 'read', 6, 'Expenses', 'Operating expenses and vouchers included in Net Profit.', '/expenses', 'Recorded Expenses'],
  ['reports', 'reports', 'read', 6, 'Reports & GST Filing', '11 business, historical profit, and GSTR-1/3B reports with PDF & Excel exports.', '/reports/sales?preset=this_month', ''],
  ['settings', 'settings', 'read', 6, 'Shop Settings & Backups', 'Shop profile, GSTIN, templates, margin rules, WhatsApp, and PostgreSQL backups.', '/settings', ''],
];

function AppIndexRedirect() {
  const user = useSelector((state) => state.auth.user);
  return <Navigate to={getDefaultAppRoute(user)} replace />;
}

export default function App() {
  const dispatch = useDispatch();
  useEffect(() => {
    dispatch(restoreSession());
  }, [dispatch]);

  return (
    <BrowserRouter>
      <ToastViewport />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/app" element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
          <Route index element={<AppIndexRedirect />} />
          <Route path="dashboard" element={<ProtectedRoute moduleName="dashboard" action="read"><DashboardPage /></ProtectedRoute>} />
          <Route path="products" element={<ProtectedRoute moduleName="products" action="read"><ProductsPage /></ProtectedRoute>} />
          <Route path="barcodes" element={<ProtectedRoute moduleName="products" action="read"><ProductsPage defaultTab="barcodes" /></ProtectedRoute>} />
          <Route path="categories" element={<ProtectedRoute moduleName="categories" action="read"><CategoriesPage /></ProtectedRoute>} />
          <Route path="staff" element={<ProtectedRoute moduleName="staff" action="read"><StaffPage /></ProtectedRoute>} />
          <Route path="design-system" element={<DesignSystemPage />} />
          {MODULE_ROUTES.map(([path, mod, act, phase, title, subtitle, url, countLabel]) => (
            <Route
              key={path}
              path={path}
              element={
                <ProtectedRoute moduleName={mod} action={act}>
                  <ModuleFoundationPage title={title} subtitle={subtitle} phaseNumber={phase} apiCheckUrl={url} countLabel={countLabel || undefined} />
                </ProtectedRoute>
              }
            />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
