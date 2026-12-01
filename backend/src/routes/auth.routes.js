'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { getEnv } = require('../config/env');
const { requireAuth } = require('../middleware/auth.middleware');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const authService = require('../services/auth.service');
const settingsService = require('../services/settings.service');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' || process.env.E2E_MODE === 'true' ? 500 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many sign-in attempts. Please try again later.' } },
});

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const result = await authService.loginUser({
      username: req.body?.username,
      password: req.body?.password,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || '',
    });

    const { cookieSecure } = getEnv();
    res.cookie('pos_token', result.token, {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'lax',
      expires: result.expiresAt,
      path: '/',
    });

    return sendSuccess(res, result, 'Signed in successfully.');
  })
);

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await authService.logoutSession(req.user.jti);
    res.clearCookie('pos_token', { path: '/' });
    return sendSuccess(res, null, 'Signed out successfully.');
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const shop = await settingsService.getShopSettings();
    return sendSuccess(res, { user: req.user, shop }, 'Session verified.');
  })
);

router.patch(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const updated = await authService.updateOwnProfile(req.user.id, req.body || {}, req.ip);
    return sendSuccess(res, updated, 'Profile updated successfully.');
  })
);

router.patch(
  '/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    await authService.changeOwnPassword(req.user.id, req.body || {}, req.ip);
    res.clearCookie('pos_token', { path: '/' });
    return sendSuccess(res, null, 'Password updated. Please sign in again.');
  })
);

router.post(
  '/forgot-password',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const out = await authService.requestPasswordReset({
      identifier: req.body?.identifier || req.body?.email || req.body?.username,
      ownerPin: req.body?.owner_pin || '',
      ipAddress: req.ip,
    });
    return sendSuccess(
      res,
      out,
      'If an active account matches that identifier, password reset instructions have been prepared.'
    );
  })
);

router.post(
  '/reset-password',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const out = await authService.resetPasswordWithToken({
      token: req.body?.token,
      newPassword: req.body?.new_password || req.body?.newPassword,
      ipAddress: req.ip,
    });
    res.clearCookie('pos_token', { path: '/' });
    return sendSuccess(res, out, 'Password has been reset successfully. You can now sign in.');
  })
);

router.post(
  '/verify-manager-pin',
  requireAuth,
  loginLimiter,
  asyncHandler(async (req, res) => {
    const result = await authService.verifyManagerPin({
      pin: req.body?.pin,
      action: req.body?.action,
      reason: req.body?.reason,
      entityType: req.body?.entity_type || 'sale',
      entityId: req.body?.entity_id || null,
      requester: req.user,
      ipAddress: req.ip,
    });
    return sendSuccess(res, result, `Approved by ${result.approvedBy.full_name}.`);
  })
);

module.exports = router;
