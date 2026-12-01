'use strict';

const express = require('express');
const { requireAuth, requirePermission, requireOwner } = require('../middleware/auth.middleware');
const { upload } = require('../middleware/upload.middleware');
const { asyncHandler, sendSuccess, ValidationError } = require('../utils/errors');
const whatsappService = require('../services/whatsapp.service');
const staffService = require('../services/staff.service');
const settingsService = require('../services/settings.service');
const backupsService = require('../services/backups.service');

const router = express.Router();

router.get('/webhooks/whatsapp', asyncHandler(async (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const creds = await settingsService.resolveWhatsappCredentials();
  if (mode === 'subscribe' && creds.webhookVerifyToken && token === creds.webhookVerifyToken) {
    return res.status(200).send(String(challenge || ''));
  }
  return res.status(403).send('Forbidden');
}));

router.post('/webhooks/whatsapp', asyncHandler(async (req, res) => {
  const sig = req.get('x-hub-signature-256') || '';
  const out = await whatsappService.handleMetaWebhookPayload(req.body, sig, req.rawBody);
  return sendSuccess(res, out);
}));

router.use(requireAuth);

router.get('/settings/lookups', asyncHandler(async (_req, res) => {
  return sendSuccess(res, await settingsService.listReferenceLookups());
}));

router.post('/uploads', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new ValidationError('Select a file to upload.');
  return sendSuccess(res, {
    filename: req.file.filename,
    url: `/uploads/${req.file.filename}`,
    size: req.file.size,
    mimetype: req.file.mimetype,
  }, 'File uploaded.', 201);
}));

router.get('/whatsapp/status', requirePermission('whatsapp', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await whatsappService.getWhatsappStatus());
}));
router.get('/whatsapp/logs', requirePermission('whatsapp', 'read'), asyncHandler(async (req, res) => {
  const out = await whatsappService.listWhatsappLogs(req.query);
  return sendSuccess(res, out.items, 'Message logs retrieved.', 200, out.meta);
}));
router.post('/whatsapp/logs/:id/retry', requirePermission('whatsapp', 'send'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await whatsappService.retryWhatsappMessage(req.params.id, req.user), 'Message retry processed.');
}));
router.post('/whatsapp/templates', requirePermission('whatsapp', 'configure'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await whatsappService.saveWhatsappTemplate(req.body), 'WhatsApp template saved.', 201);
}));

router.get('/roles/schema', requirePermission('staff', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, staffService.getPermissionSchema());
}));
router.get('/roles', requirePermission('staff', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await staffService.listRoles());
}));
router.post('/roles', requireOwner, asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.createRole(req.body || {}, req.user), 'Role created.', 201);
}));
router.put('/roles/:id', requireOwner, asyncHandler(async (req, res) => {
  const payload = req.body?.permissions && Object.keys(req.body).length === 1 ? req.body.permissions : req.body;
  return sendSuccess(res, await staffService.updateRolePermissions(req.params.id, payload, req.user), 'Role permissions updated.');
}));
router.delete('/roles/:id', requireOwner, asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.deleteRole(req.params.id, req.user), 'Role deleted.');
}));

router.get('/staff', requirePermission('staff', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.listStaff(req.query || {}));
}));
router.get('/staff/:id', requirePermission('staff', 'read'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.getStaffById(req.params.id));
}));
router.post('/staff', requirePermission('staff', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.createStaff(req.body, req.user), 'Staff account created.', 201);
}));
router.put('/staff/:id', requirePermission('staff', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await staffService.updateStaff(req.params.id, req.body, req.user), 'Staff account updated.');
}));
router.patch('/staff/:id/status', requirePermission('staff', 'write'), asyncHandler(async (req, res) => {
  const updated = await staffService.setStaffStatus(req.params.id, req.body?.is_active, req.user);
  return sendSuccess(res, updated, updated.is_active ? 'Staff account activated.' : 'Staff account deactivated.');
}));
router.post('/staff/:id/reset-password', requirePermission('staff', 'write'), asyncHandler(async (req, res) => {
  const out = await staffService.resetStaffPassword(req.params.id, req.body || {}, req.user, req.ip);
  return sendSuccess(res, out, 'Staff password reset completed.');
}));
router.get('/audit-logs', requirePermission('staff', 'read'), asyncHandler(async (req, res) => {
  const out = await staffService.listAuditLogs(req.query);
  return sendSuccess(res, out.items, 'Audit logs retrieved.', 200, out.meta);
}));

router.get('/settings', requirePermission('settings', 'read'), asyncHandler(async (_req, res) => {
  return sendSuccess(res, await settingsService.getShopSettings());
}));
router.put('/settings', requirePermission('settings', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await settingsService.updateShopSettings(req.body, req.user), 'Shop settings saved.');
}));
router.put('/settings/whatsapp', requirePermission('whatsapp', 'configure'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await settingsService.updateWhatsappConfig(req.body, req.user), 'WhatsApp Cloud API configuration saved.');
}));
router.post('/settings/payment-methods', requirePermission('settings', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await settingsService.savePaymentMethod(req.body, req.user), 'Payment method saved.', 201);
}));
router.post('/settings/tax-slabs', requirePermission('settings', 'write'), asyncHandler(async (req, res) => {
  return sendSuccess(res, await settingsService.saveTaxSlab(req.body, req.user), 'Tax slab saved.', 201);
}));

router.get('/backups', requireOwner, asyncHandler(async (_req, res) => {
  return sendSuccess(res, await backupsService.listBackups());
}));
router.post('/backups/export', requireOwner, asyncHandler(async (req, res) => {
  const out = await backupsService.createLogicalBackup(req.user, 'manual');
  if (req.query.download === 'true') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${out.snapshot.backup_name}"`);
    return res.send(JSON.stringify(out.bundle, null, 2));
  }
  return sendSuccess(res, out, 'Backup created successfully.', 201);
}));
router.post('/backups/restore', requireOwner, asyncHandler(async (req, res) => {
  const result = await backupsService.restoreLogicalBackup(req.body?.bundle || req.body, req.user);
  return sendSuccess(res, result, 'Database restored successfully.');
}));

module.exports = router;

