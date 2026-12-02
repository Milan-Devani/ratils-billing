'use strict';

const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth.middleware');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const salesService = require('../services/sales.service');
const creditNotesService = require('../services/credit-notes.service');
const settingsService = require('../services/settings.service');
const invoiceDocService = require('../services/invoice-document.service');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/payment-methods',
  requirePermission('pos', 'sell'),
  asyncHandler(async (_req, res) => {
    const methods = await salesService.listActivePaymentMethods();
    return sendSuccess(res, methods, 'Active payment methods retrieved.');
  })
);

router.post(
  '/sales/preview',
  requirePermission('pos', 'sell'),
  asyncHandler(async (req, res) => {
    const preview = await salesService.previewPosSale(req.body, req.user);
    return sendSuccess(res, preview, 'Bill preview calculated.');
  })
);

router.get(
  '/sales/summary',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const summary = await salesService.getSalesSummary(req.query, req.user);
    return sendSuccess(res, summary, 'Sales summary retrieved.');
  })
);

router.post(
  '/sales',
  requirePermission('pos', 'sell'),
  asyncHandler(async (req, res) => {
    const sale = await salesService.createPosSale(req.body, req.user);
    return sendSuccess(res, sale, sale.idempotentReplay ? 'Invoice already recorded.' : 'Sale completed successfully.', sale.idempotentReplay ? 200 : 201);
  })
);

router.get(
  '/sales',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const out = await salesService.listSales(req.query, req.user);
    return sendSuccess(res, out.items, 'Invoices retrieved.', 200, out.meta);
  })
);

router.get(
  '/sales/:id',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const sale = await salesService.getSaleById(req.params.id, req.user);
    return sendSuccess(res, sale);
  })
);

router.post(
  '/sales/:id/payments',
  requirePermission('sales', 'write'),
  asyncHandler(async (req, res) => {
    const sale = await salesService.recordInvoicePayment(req.params.id, req.body, req.user);
    return sendSuccess(res, sale, 'Payment recorded.');
  })
);

router.post(
  '/sales/:id/cancel',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const cancelled = await creditNotesService.cancelSaleInvoice(req.params.id, req.body, req.user);
    return sendSuccess(res, cancelled, 'Invoice cancelled and stock restored.');
  })
);

router.post(
  '/sales/:id/returns',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const creditNote = await creditNotesService.createSaleReturn(req.params.id, req.body, req.user);
    return sendSuccess(res, creditNote, `Credit note ${creditNote.credit_note_number} issued.`, 201);
  })
);

router.get(
  '/sales/:id/pdf',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const [sale, shop] = await Promise.all([
      salesService.getSaleById(req.params.id, { role_key: 'sales_staff', is_active: true, permissions: {} }),
      settingsService.getShopSettings(),
    ]);
    const pdfBuf = await invoiceDocService.generateSaleInvoicePdf(sale, shop);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${sale.invoice_number}.pdf"`);
    return res.send(pdfBuf);
  })
);

router.get(
  '/sales/:id/thermal',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const [sale, shop] = await Promise.all([
      salesService.getSaleById(req.params.id, { role_key: 'sales_staff', is_active: true, permissions: {} }),
      settingsService.getShopSettings(),
    ]);
    const html = invoiceDocService.buildThermalReceiptHtml(sale, shop, req.query.width || '80mm');
    if (req.query.format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    return sendSuccess(res, { invoice_number: sale.invoice_number, html, sale });
  })
);

router.post(
  '/sales/:id/whatsapp',
  requirePermission('whatsapp', 'send'),
  asyncHandler(async (req, res) => {
    const msg = await salesService.sendInvoiceOverWhatsapp(req.params.id, req.user, req.body?.idempotency_key);
    return sendSuccess(res, msg, msg.status === 'sent' ? 'Invoice sent on WhatsApp.' : `WhatsApp status: ${msg.status}`);
  })
);

router.get(
  '/credit-notes',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const out = await creditNotesService.listCreditNotes(req.query, req.user);
    return sendSuccess(res, out.items, 'Credit notes retrieved.', 200, out.meta);
  })
);

router.get(
  '/sales/:id/print',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const [sale, shop] = await Promise.all([
      salesService.getSaleById(req.params.id, { role_key: 'sales_staff', is_active: true, permissions: {} }),
      settingsService.getShopSettings(),
    ]);
    const html = invoiceDocService.buildA4InvoiceHtml(sale, shop);
    if (req.query.format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    return sendSuccess(res, { invoice_number: sale.invoice_number, html, sale });
  })
);

router.get(
  '/credit-notes/:id',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const cn = await creditNotesService.getCreditNoteById(req.params.id, req.user);
    return sendSuccess(res, cn);
  })
);

router.get(
  '/credit-notes/:id/print',
  requirePermission('sales', 'read'),
  asyncHandler(async (req, res) => {
    const [cn, shop] = await Promise.all([
      creditNotesService.getCreditNoteById(req.params.id, { role_key: 'sales_staff', is_active: true, permissions: {} }),
      settingsService.getShopSettings(),
    ]);
    const html = invoiceDocService.buildCreditNoteHtml(cn, shop);
    if (req.query.format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    return sendSuccess(res, { credit_note_number: cn.credit_note_number, html, credit_note: cn });
  })
);

module.exports = router;
