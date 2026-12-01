'use strict';

// Preserves Posnic HMAC-signed short-lived Manager Approval Token
// (Original source: api/src/utils/approval-token.util.js,
//  © Posnic Innovations Private Limited, AGPL-3.0-only; adapted 2026-12-01).

const crypto = require('crypto');
const { getEnv } = require('../config/env');

const DEFAULT_APPROVAL_TTL_MS = 5 * 60 * 1000; // 5 minutes

function signApprovalToken(payload = {}, ttlMs = DEFAULT_APPROVAL_TTL_MS) {
  const { jwtSecret } = getEnv();
  const body = {
    ...payload,
    exp: payload.exp || Date.now() + ttlMs,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', jwtSecret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyApprovalToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const { jwtSecret } = getEnv();
  const expected = crypto.createHmac('sha256', jwtSecret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function assertValidApproval(token, requiredActions, requesterUserId) {
  const payload = verifyApprovalToken(token);
  if (!payload) return null;
  const allowedActions = Array.isArray(requiredActions) ? requiredActions : [requiredActions];
  if (!allowedActions.includes(payload.action) && payload.action !== 'all_pos_overrides') {
    return null;
  }
  if (requesterUserId && String(payload.requested_by) !== String(requesterUserId)) {
    return null;
  }
  return payload;
}

module.exports = {
  signApprovalToken,
  verifyApprovalToken,
  assertValidApproval,
  DEFAULT_APPROVAL_TTL_MS,
};
