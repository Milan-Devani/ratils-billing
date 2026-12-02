'use strict';

const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth.middleware');
const { canViewFinancials, stripFinancialFields } = require('../config/permissions');
const { asyncHandler, sendSuccess, ForbiddenError } = require('../utils/errors');
const expensesService = require('../services/expenses.service');
const reportsService = require('../services/reports.service');
const reportExportService = require('../services/report-export.service');
const settingsService = require('../services/settings.service');

const router = express.Router();
router.use(requireAuth);

// Expenses
router.get('/expenses/summary', requirePermission('expenses', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await expensesService.getExpensesSummary());
}));
router.get('/expenses/categories', requirePermission('expenses', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await expensesService.listExpenseCategories());
}));
router.post('/expenses/categories', requirePermission('expenses', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await expensesService.saveExpenseCategory(req.body), 'Expense category saved.', 201);
}));
router.get('/expenses', requirePermission('expenses', 'read'), asyncHandler(async (req, res) => {
  const out = await expensesService.listExpenses(req.query);
  return sendSuccess(res, { items: out.items, totalAmount: out.totalAmount }, 'Expenses retrieved.', 200, out.meta);
}));
router.post('/expenses', requirePermission('expenses', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await expensesService.saveExpense(null, req.body, req.user), 'Expense recorded.', 201);
}));
router.put('/expenses/:id', requirePermission('expenses', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await expensesService.saveExpense(req.params.id, req.body, req.user), 'Expense updated.');
}));
router.delete('/expenses/:id', requirePermission('expenses', 'delete'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await expensesService.deleteExpense(req.params.id, req.user), 'Expense deleted.');
}));

// Dashboard
router.get('/dashboard', requirePermission('dashboard', 'read'), asyncHandler(async (req, res) => {
  const data = await reportsService.getDashboardData(req.query);
  return sendSuccess(res, stripFinancialFields(data, req.user));
}));

// Reports & PDF/Excel/CSV/JSON Exports
router.get('/reports/:reportType/export', requirePermission('reports', 'export'), asyncHandler(async (req, res) => {
  const reportType = req.params.reportType;
  if (['profit', 'product-category'].includes(reportType) && !canViewFinancials(req.user)) {
    throw new ForbiddenError('Financial profit reports require financial access permission.');
  }
  const report = await reportsService.generateReport(reportType, req.query);
  const shop = await settingsService.getShopSettings();
  const format = String(req.query.format || 'xlsx').toLowerCase();

  if (format === 'json' && reportType === 'gst') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="gstr1-b2b-${report.range.fromDateStr}.json"`);
    return res.send(JSON.stringify(report.gstr1_b2b_portal_json, null, 2));
  }

  const safeRows = stripFinancialFields(report.rows || [], req.user);
  const safeSummary = stripFinancialFields(report.summary || {}, req.user);

  if (format === 'csv') {
    const csv = reportExportService.exportReportToCsv(report.columns, safeRows);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${reportType}-report.csv"`);
    return res.send(csv);
  }

  if (format === 'pdf') {
    const pdfBuf = await reportExportService.exportReportToPdf(
      report.title,
      shop?.shop_name,
      `${report.range.fromDateStr} to ${report.range.toDateStr}`,
      report.columns,
      safeRows,
      safeSummary
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${reportType}-report.pdf"`);
    return res.send(pdfBuf);
  }

  const xlsxBuf = await reportExportService.exportReportToExcel(report.title, report.columns, safeRows, safeSummary);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${reportType}-report.xlsx"`);
  return res.send(Buffer.from(xlsxBuf));
}));

router.get('/reports/:reportType', requirePermission('reports', 'read'), asyncHandler(async (req, res) => {
  const reportType = req.params.reportType;
  if (['profit', 'product-category'].includes(reportType) && !canViewFinancials(req.user)) {
    throw new ForbiddenError('Financial profit reports require financial access permission.');
  }
  const report = await reportsService.generateReport(reportType, req.query);
  return sendSuccess(res, stripFinancialFields(report, req.user));
}));

module.exports = router;
