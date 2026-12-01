'use strict';

const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth.middleware');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const inventoryService = require('../services/inventory.service');
const suppliersService = require('../services/suppliers.service');
const purchasesService = require('../services/purchases.service');
const customersService = require('../services/customers.service');
const whatsappService = require('../services/whatsapp.service');

const router = express.Router();
router.use(requireAuth);

// Inventory
router.get('/inventory/summary', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await inventoryService.getInventorySummary(req.user));
}));
router.get('/inventory/movements', requirePermission('inventory', 'read'), asyncHandler(async (req, res) => {
  const out = await inventoryService.listStockMovements(req.query, req.user);
  return sendSuccess(res, out.items, 'Stock movements retrieved.', 200, out.meta);
}));
router.post('/inventory/adjustments', requirePermission('inventory', 'adjust'), asyncHandler(async (req, res) => {
  const adj = await inventoryService.createStockAdjustment(req.body, req.user);
  return sendSuccess(res, adj, `Stock adjustment ${adj.adjustment_number} recorded.`, 201);
}));

// Suppliers
router.get('/suppliers', requirePermission('suppliers', 'read'), asyncHandler(async (req, res) => {
  const out = await suppliersService.listSuppliers(req.query);
  return sendSuccess(res, out.items, 'Suppliers retrieved.', 200, out.meta);
}));
router.get('/suppliers/:id', requirePermission('suppliers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.getSupplierDetails(req.params.id));
}));
router.post('/suppliers', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.saveSupplier(null, req.body, req.user), 'Supplier created.', 201);
}));
router.put('/suppliers/:id', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.saveSupplier(req.params.id, req.body, req.user), 'Supplier updated.');
}));
router.post('/suppliers/:id/payments', requirePermission('suppliers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await suppliersService.recordSupplierPayment(req.params.id, req.body, req.user), 'Supplier payment recorded.');
}));

// Purchases
router.get('/purchases', requirePermission('purchases', 'read'), asyncHandler(async (req, res) => {
  const out = await purchasesService.listPurchases(req.query);
  return sendSuccess(res, out.items, 'Purchases retrieved.', 200, out.meta);
}));
router.get('/purchases/:id', requirePermission('purchases', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await purchasesService.getPurchaseById(req.params.id));
}));
router.post('/purchases', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const item = await purchasesService.createPurchase(req.body, req.user);
  return sendSuccess(res, item, `Purchase bill ${item.purchase_number} recorded.`, 201);
}));
router.post('/purchases/:id/returns', requirePermission('purchases', 'write'), asyncHandler(async (req, res) => {
  const out = await purchasesService.createPurchaseReturn(req.params.id, req.body, req.user);
  return sendSuccess(res, out, `Purchase return ${out.return_number} recorded.`, 201);
}));

// Customers & Birthdays
router.get('/customers/groups', requirePermission('customers', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await customersService.listCustomerGroups());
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
router.get('/customers/:id', requirePermission('customers', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.getCustomerDetails(req.params.id));
}));
router.post('/customers', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.saveCustomer(null, req.body, req.user), 'Customer saved.', 201);
}));
router.put('/customers/:id', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.saveCustomer(req.params.id, req.body, req.user), 'Customer updated.');
}));
router.post('/customers/:id/payments', requirePermission('customers', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await customersService.recordCustomerPayment(req.params.id, req.body, req.user), 'Customer payment recorded.');
}));

module.exports = router;
