'use strict';

const jwt = require('jsonwebtoken');
const db = require('../db/postgres');
const { getEnv } = require('../config/env');
const { resolvePermissions, hasPermission, ROLE_KEYS } = require('../config/permissions');
const { UnauthorizedError, ForbiddenError, asyncHandler } = require('../utils/errors');

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies.pos_token) {
    return req.cookies.pos_token;
  }
  return null;
}

const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new UnauthorizedError('Authentication required. Please sign in.');
  }

  const { jwtSecret } = getEnv();
  let decoded;
  try {
    decoded = jwt.verify(token, jwtSecret);
  } catch {
    throw new UnauthorizedError('Your session has expired or is invalid. Please sign in again.');
  }

  if (!decoded?.sub || !decoded?.jti) {
    throw new UnauthorizedError('Invalid session token.');
  }

  const res = await db.query(
    `SELECT
       u.id, u.username, u.full_name, u.email, u.phone, u.is_active, u.auth_version,
       u.permission_overrides, u.max_discount_override, u.last_login_at, u.created_at,
       (u.manager_pin_hash IS NOT NULL) AS has_manager_pin,
       r.id AS role_id, r.role_key, r.name AS role_name, r.permissions AS role_permissions,
       s.revoked_at, s.expires_at
     FROM users u
     JOIN roles r ON r.id = u.role_id
     JOIN user_sessions s ON s.token_jti = $2 AND s.user_id = u.id
     WHERE u.id = $1`,
    [decoded.sub, decoded.jti]
  );

  const row = res.rows[0];
  if (!row) {
    throw new UnauthorizedError('Session is no longer active. Please sign in again.');
  }
  if (!row.is_active) {
    throw new ForbiddenError('This staff account has been deactivated.', 'ACCOUNT_DISABLED');
  }
  if (row.revoked_at || new Date(row.expires_at) <= new Date()) {
    throw new UnauthorizedError('Session has expired. Please sign in again.');
  }
  if (Number(row.auth_version) !== Number(decoded.ver)) {
    throw new UnauthorizedError('Account credentials changed. Please sign in again.');
  }

  const permissions = resolvePermissions(row.role_permissions, row.permission_overrides);
  req.user = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    is_active: row.is_active,
    role_id: row.role_id,
    role_key: row.role_key,
    role_name: row.role_name,
    has_manager_pin: Boolean(row.has_manager_pin),
    last_login_at: row.last_login_at,
    created_at: row.created_at,
    max_discount_override: row.max_discount_override,
    permissions,
    jti: decoded.jti,
  };
  next();
});

function requirePermission(moduleName, action) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError());
    }
    if (!hasPermission(req.user, moduleName, action)) {
      return next(
        new ForbiddenError(
          `Access denied: requires ${moduleName}.${action} permission.`,
          'PERMISSION_DENIED'
        )
      );
    }
    return next();
  };
}

function requireOwner(req, _res, next) {
  if (!req.user) return next(new UnauthorizedError());
  if (req.user.role_key !== ROLE_KEYS.OWNER) {
    return next(new ForbiddenError('Only the Shop Owner can perform this operation.', 'OWNER_REQUIRED'));
  }
  return next();
}

module.exports = {
  extractToken,
  requireAuth,
  requirePermission,
  requireOwner,
};
