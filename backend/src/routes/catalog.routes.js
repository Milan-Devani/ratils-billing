'use strict';

const express = require('express');
const { requireAuth, requirePermission } = require('../middleware/auth.middleware');
const { canViewFinancials } = require('../config/permissions');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const categoriesService = require('../services/categories.service');
const attributesService = require('../services/attributes.service');
const productsService = require('../services/products.service');
const productsIoService = require('../services/products-io.service');
const variantsService = require('../services/variants.service');
const barcodesService = require('../services/barcodes.service');

const router = express.Router();
router.use(requireAuth);

router.get('/categories', requirePermission('categories', 'read'), asyncHandler(async (req, res) => {
  const paginate = req.query.paginate === 'true' || Boolean(req.query.page);
  const out = await categoriesService.listCategories({
    includeInactive: req.query.include_inactive === 'true',
    status: req.query.status,
    search: req.query.search,
    sort: req.query.sort,
    page: req.query.page,
    limit: req.query.limit,
    paginate,
  });
  if (paginate) return sendSuccess(res, out.items, 'Categories retrieved.', 200, out.meta);
  return sendSuccess(res, out);
}));
router.post('/categories', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await categoriesService.saveCategory(null, req.body, req.user), 'Category created.', 201);
}));
router.put('/categories/:id', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await categoriesService.saveCategory(req.params.id, req.body, req.user), 'Category updated.');
}));
router.patch('/categories/:id/status', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  const updated = await categoriesService.setCategoryStatus(req.params.id, req.body?.is_active, req.user);
  return sendSuccess(res, updated, updated.is_active ? 'Category activated.' : 'Category deactivated.');
}));
router.delete('/categories/:id', requirePermission('categories', 'delete'), asyncHandler(async (req, res) => {
  const reassignTo = req.query.reassign_to_category_id || req.body?.reassign_to_category_id || null;
  const out = await categoriesService.deleteCategory(req.params.id, req.user, { reassignToCategoryId: reassignTo });
  return sendSuccess(res, out, out.reassigned_count ? `Reassigned ${out.reassigned_count} product(s) and deleted category.` : 'Category deleted.');
}));

router.get('/attributes', requirePermission('categories', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await attributesService.listAttributes({ vertical: req.query.vertical || '', includeInactive: req.query.include_inactive === 'true' }));
}));
router.post('/attributes', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await attributesService.saveAttribute(null, req.body, req.user), 'Attribute created.', 201);
}));
router.put('/attributes/:id', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await attributesService.saveAttribute(req.params.id, req.body, req.user), 'Attribute updated.');
}));
router.delete('/attributes/:id', requirePermission('categories', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await attributesService.deleteAttribute(req.params.id, req.user), 'Attribute deactivated.');
}));

router.get('/products/summary', requirePermission('products', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await productsService.getCatalogSummary(req.user));
}));
router.post('/products/generate-sku', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await variantsService.generateUniqueSkus(req.body || {}), 'Generated unique SKU(s).');
}));
router.get('/products/import-template', requirePermission('products', 'read'), asyncHandler(async (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="products-import-template.csv"');
  return res.send(productsIoService.getProductImportCsvTemplate());
}));
router.get('/products/export', requirePermission('products', 'read'), asyncHandler(async (req, res) => {
  const canSeeCost = canViewFinancials(req.user);
  if (req.query.format === 'csv') {
    const csv = await productsIoService.exportProductsCsv(canSeeCost);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="products-catalog.csv"');
    return res.send(csv);
  }
  const buffer = await productsIoService.exportProductsExcel(canSeeCost);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="products-catalog.xlsx"');
  return res.send(Buffer.from(buffer));
}));
router.post('/products/import', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  const rows = req.body?.csv_text ? productsIoService.parseCsvTextToRows(req.body.csv_text) : req.body?.rows || [];
  const out = await productsIoService.importProductsFromRows(rows, req.user);
  return sendSuccess(res, out, `Imported ${out.importedCount} product(s).`, 201);
}));
router.get('/products', requirePermission('products', 'read'), asyncHandler(async (req, res) => {
  const result = await productsService.listProducts(req.query, req.user);
  return sendSuccess(res, result.items, 'Products retrieved.', 200, result.meta);
}));
router.get('/products/:id', requirePermission('products', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await productsService.getProductById(req.params.id, req.user));
}));
router.post('/products', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await productsService.saveProduct(null, req.body, req.user), 'Product saved.', 201);
}));
router.put('/products/:id', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await productsService.saveProduct(req.params.id, req.body, req.user), 'Product updated.');
}));
router.patch('/products/:id/status', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  const updated = await productsService.archiveProduct(req.params.id, req.body?.status || 'archived', req.user);
  return sendSuccess(res, updated, `Product marked ${updated.status}.`);
}));
router.delete('/products/:id', requirePermission('products', 'archive'), asyncHandler(async (req, res) => {
  const out = await productsService.deleteOrArchiveProduct(req.params.id, req.user);
  return sendSuccess(res, out, 'Product archived safely to preserve historical records.');
}));

router.get('/variants', requirePermission('products', 'read'), asyncHandler(async (req, res) => {
  const out = await variantsService.listVariants(req.query || {}, req.user);
  return sendSuccess(res, out.items, 'Variants retrieved.', 200, out.meta);
}));
router.put('/variants/:id', requirePermission('products', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await variantsService.updateVariantById(req.params.id, req.body || {}, req.user), 'Variant updated.');
}));

function requireBarcodeOrProductPerm(barcodeAction, productAction) {
  return (req, res, next) => {
    const bp = req.user?.permissions?.barcodes;
    if (bp && typeof bp[barcodeAction] === 'boolean') {
      return requirePermission('barcodes', barcodeAction)(req, res, next);
    }
    return requirePermission('products', productAction)(req, res, next);
  };
}

router.get('/barcodes/lookup', requireBarcodeOrProductPerm('read', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await barcodesService.lookupVariantByBarcode(req.query.code, req.user));
}));
router.post('/barcodes/generate', requireBarcodeOrProductPerm('generate', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await barcodesService.generateUniqueBarcodes(req.body?.count || 1), 'Generated Code 128 barcode(s).');
}));
router.post('/barcodes/assign-bulk', requireBarcodeOrProductPerm('generate', 'write'), asyncHandler(async (req, res) => {
  const out = await barcodesService.assignBulkBarcodes(req.body || {}, req.user);
  return sendSuccess(res, out, `Assigned ${out.assignedCount} barcode(s).`);
}));
router.get('/barcodes/preview', requireBarcodeOrProductPerm('read', 'read'), asyncHandler(async (req, res) => {
  const format = req.query.format === 'png' ? 'png' : 'svg';
  const rendered = await barcodesService.renderSingleBarcodePreview(req.query.code, format);
  if (format === 'png') {
    res.setHeader('Content-Type', 'image/png');
    return res.send(rendered);
  }
  return sendSuccess(res, { barcode: req.query.code, svg: rendered });
}));
router.post('/barcodes/labels/pdf', requireBarcodeOrProductPerm('print', 'read'), asyncHandler(async (req, res) => {
  const pdfBuf = await barcodesService.buildLabelsPdfForVariants(req.body?.items || [], req.body?.config || {});
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="barcode-labels.pdf"');
  return res.send(pdfBuf);
}));

module.exports = router;

