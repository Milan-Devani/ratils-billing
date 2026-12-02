'use strict';

const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth.middleware');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const inventoryService = require('../services/inventory.service');
const suppliersService = require('../services/suppliers.service');
const purchasesService = require('../services/purchases.service');
const settingsService = require('../services/settings.service');
const customersService = require('../services/customers.service');
const customersIoService = require('../services/customers-io.service');
const whatsappService = require('../services/whatsapp.service');

const router = express.Router();
router.use(requireAuth);

// Inventory
router.get('/inventory/summary', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await inventoryService.getInventorySummary(req.user));
}));
router.get('/inventory/stock', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  const out = await inventoryService.listCurrentStock(req.query || {}, req.user);
  return sendSuccess(res, out.items, 'Current stock retrieved.', 200, out.meta);
}));
router.get('/inventory/movements', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  const out = await inventoryService.listStockMovements(req.query, req.user);
  return sendSuccess(res, out.items, 'Stock movements retrieved.', 200, out.meta);
}));
router.get('/inventory/adjustments', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  const out = await inventoryService.listStockAdjustments(req.query || {}, req.user);
  return sendSuccess(res, out.items, 'Stock adjustments retrieved.', 200, out.meta);
}));
router.post('/inventory/adjustments', requirePermission('inventory', 'adjust'), asyncHandler(async (req, res) => {
  const adj = await inventoryService.createStockAdjustment(req.body, req.user);
  return sendSuccess(res, adj, `Stock adjustment ${adj.adjustment_number} recorded.`, 201);
}));

// Suppliers
router.get('/suppliers/summary', requirePermission('suppliers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.getSuppliersSummary(req.user));
}));
router.get('/suppliers', requirePermission('suppliers', 'read'), asyncHandler(async (req, res) => {
  const out = await suppliersService.listSuppliers(req.query, req.user);
  return sendSuccess(res, out.items, 'Suppliers retrieved.', 200, out.meta);
}));
router.get('/suppliers/:id', requirePermission('suppliers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.getSupplierDetails(req.params.id, req.user));
}));
router.post('/suppliers', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.saveSupplier(null, req.body, req.user), 'Supplier created.', 201);
}));
router.put('/suppliers/:id', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.saveSupplier(req.params.id, req.body, req.user), 'Supplier updated.');
}));
router.patch('/suppliers/:id/status', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  const out = await suppliersService.setSupplierStatus(req.params.id, req.body?.status, req.user);
  return sendSuccess(res, out, `Supplier marked ${out.status}.`);
}));
router.post(
  '/suppliers/:id/payments',
  requirePermission('suppliers', 'write'),
  requirePermission('financials', 'read'),
  asyncHandler(async (req, res) => {
    return sendSuccess(res, await suppliersService.recordSupplierPayment(req.params.id, req.body, req.user), 'Supplier payment recorded.');
  })
);

// Purchases & Stock Receiving
router.get('/purchases/summary', requirePermission('purchases', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await purchasesService.getPurchasesSummary());
}));
router.get('/purchases', requirePermission('purchases', 'read'), asyncHandler(async (req, res) => {
  const out = await purchasesService.listPurchases(req.query);
  return sendSuccess(res, out.items, 'Purchases retrieved.', 200, out.meta);
}));
router.get('/purchases/:id', requirePermission('purchases', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await purchasesService.getPurchaseById(req.params.id));
}));
router.get('/purchases/:id/print', requirePermission('purchases', 'read'), asyncHandler(async (req, res) => {
  const [purchase, shop] = await Promise.all([
    purchasesService.getPurchaseById(req.params.id),
    settingsService.getShopSettings(),
  ]);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(purchasesService.renderPurchaseReceiptHtml(purchase, shop));
}));
router.post('/purchases', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const item = await purchasesService.createPurchase(req.body, req.user);
  const label = ['draft', 'ordered'].includes(item.status) ? 'Purchase order' : 'Purchase bill';
  return sendSuccess(res, item, `${label} ${item.purchase_number} recorded.`, 201);
}));
router.post('/purchases/:id/receive', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const out = await purchasesService.receivePurchaseItems(req.params.id, req.body || {}, req.user);
  return sendSuccess(res, out, `Stock receipt ${out.receipt.receipt_number} confirmed.`);
}));
router.post(
  '/purchases/:id/payments',
  requirePermission('purchases', 'write'),
  requirePermission('financials', 'read'),
  asyncHandler(async (req, res) => {
    const out = await purchasesService.recordPurchasePayment(req.params.id, req.body || {}, req.user);
    return sendSuccess(res, out, 'Purchase payment recorded.');
  })
);
router.post('/purchases/:id/cancel', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const out = await purchasesService.cancelPurchaseOrder(req.params.id, req.body || {}, req.user);
  return sendSuccess(res, out, 'Purchase order cancelled.');
}));
router.post('/purchases/:id/returns', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const out = await purchasesService.createPurchaseReturn(req.params.id, req.body, req.user);
  return sendSuccess(res, out, `Purchase return ${out.return_number} recorded.`, 201);
}));

// Customers, Purchase History, Khata & CSV Import/Export
router.get('/customers/summary', requirePermission('customers', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await customersService.getCustomersSummary());
}));
router.get('/customers/groups', requirePermission('customers', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await customersService.listCustomerGroups());
}));
router.get('/customers/import-template', requirePermission('customers', 'read'), asyncHandler(async (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="customers-import-template.csv"');
  return res.send(customersIoService.getCustomerImportCsvTemplate());
}));
router.get('/customers/export', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  const csv = await customersIoService.exportCustomersCsv(req.query || {});
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="customers-directory.csv"');
  return res.send(csv);
}));
router.post('/customers/import/preview', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  const rows = req.body?.csv_text ? customersIoService.parseCustomerCsvText(req.body.csv_text) : req.body?.rows || [];
  return sendSuccess(res, await customersIoService.previewCustomerImportRows(rows), 'Customer import preview ready.');
}));
router.post('/customers/import', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  const rows = req.body?.csv_text ? customersIoService.parseCustomerCsvText(req.body.csv_text) : req.body?.rows || [];
  const out = await customersIoService.importCustomersFromRows(rows, req.user, {
    import_valid_only: req.body?.import_valid_only,
    mode: req.body?.mode,
  });
  return sendSuccess(res, out, `Imported ${out.importedCount} customer(s).`, 201);
}));
router.get('/customers/birthdays', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.listBirthdays({ daysAhead: req.query.days ?? 7 }));
}));
router.post('/customers/birthdays/send-today', requirePermission('whatsapp', 'send'), asyncHandler(async (req, res) => {
  const out = await whatsappService.runBirthdayGreetings({ actor: req.user });
  return sendSuccess(res, out, `Processed ${out.processedCount} birthday greeting(s).`);
}));
router.get('/customers', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  const out = await customersService.listCustomers(req.query);
  return sendSuccess(res, out.items, 'Customers retrieved.', 200, out.meta);
}));
router.get('/customers/:id/history', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  const out = await customersService.getCustomerPurchaseHistory(req.params.id, req.query || {});
  return sendSuccess(res, out.items, 'Customer purchase history retrieved.', 200, out.meta);
}));
router.get('/customers/:id', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.getCustomerDetails(req.params.id));
}));
router.post('/customers', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.saveCustomer(null, req.body, req.user), 'Customer saved.', 201);
}));
router.put('/customers/:id', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.saveCustomer(req.params.id, req.body, req.user), 'Customer updated.');
}));
router.patch('/customers/:id/status', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  const updated = await customersService.setCustomerStatus(req.params.id, req.body?.status, req.user);
  return sendSuccess(res, updated, `Customer marked ${updated.status}.`);
}));
router.post('/customers/:id/payments', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.recordCustomerPayment(req.params.id, req.body, req.user), 'Customer payment recorded.');
}));
router.post('/customers/:id/adjustments', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.recordCustomerBalanceAdjustment(req.params.id, req.body, req.user), 'Customer balance adjusted.');
}));

module.exports = router;
