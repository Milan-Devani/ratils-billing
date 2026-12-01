'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/postgres');
const { getEnv } = require('../config/env');
const { resolvePermissions, hasPermission } = require('../config/permissions');
const { signApprovalToken } = require('../domain/approval-token');
const { writeAuditLog } = require('../utils/audit');
const { UnauthorizedError, ForbiddenError, ValidationError } = require('../utils/errors');

async function loginUser({ username, password, ipAddress = null, userAgent = null }) {
  const identifier = String(username || '').trim();
  if (!identifier || !password) {
    throw new ValidationError('Username and password are required.');
  }

  const res = await db.query(
    `SELECT
       u.id, u.username, u.full_name, u.email, u.phone, u.password_hash,
       u.is_active, u.auth_version, u.permission_overrides, u.max_discount_override,
       u.last_login_at, u.created_at, (u.manager_pin_hash IS NOT NULL) AS has_manager_pin,
       r.id AS role_id, r.role_key, r.name AS role_name, r.permissions AS role_permissions
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE LOWER(u.username) = LOWER($1)
        OR (u.email IS NOT NULL AND LOWER(u.email) = LOWER($1))
        OR (u.phone IS NOT NULL AND u.phone = $1)
     LIMIT 1`,
    [identifier]
  );

  const user = res.rows[0];
  if (!user) throw new UnauthorizedError('Invalid username or password.');
  if (!user.is_active) {
    throw new ForbiddenError('This staff account is inactive. Contact the Shop Owner.', 'ACCOUNT_DISABLED');
  }

  const valid = await bcrypt.compare(String(password), user.password_hash);
  if (!valid) throw new UnauthorizedError('Invalid username or password.');

  const jti = crypto.randomBytes(24).toString('hex');
  const { jwtSecret, jwtExpiresIn } = getEnv();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await db.withTransaction(async (client) => {
    await client.query(
      `INSERT INTO user_sessions (user_id, token_jti, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, jti, ipAddress, userAgent, expiresAt]
    );
    await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
    await writeAuditLog(client, {
      actorId: user.id,
      actorName: user.full_name,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.full_name} (${user.role_name}) signed in.`,
      ipAddress,
    });
  });

  const token = jwt.sign(
    { sub: user.id, jti, role: user.role_key, ver: user.auth_version },
    jwtSecret,
    { expiresIn: jwtExpiresIn }
  );

  const permissions = resolvePermissions(user.role_permissions, user.permission_overrides);
  const shopRes = await db.query(
    `SELECT shop_name, legal_name, business_type, logo_url, currency_code, currency_symbol,
            timezone, gst_enabled, gstin, state, state_code, max_staff_discount_percent,
            manager_max_discount_percent, min_margin_percent, below_cost_policy
     FROM shop_settings WHERE id = 1`
  );

  return {
    token,
    expiresAt,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role_id: user.role_id,
      role_key: user.role_key,
      role_name: user.role_name,
      has_manager_pin: Boolean(user.has_manager_pin),
      last_login_at: new Date().toISOString(),
      created_at: user.created_at,
      max_discount_override: user.max_discount_override,
      permissions,
    },
    shop: shopRes.rows[0] || null,
  };
}

async function logoutSession(jti) {
  if (!jti) return;
  await db.query('UPDATE user_sessions SET revoked_at = NOW() WHERE token_jti = $1', [jti]);
}

async function changeOwnPassword(userId, { currentPassword, newPassword }, ipAddress = null) {
  if (!currentPassword || !newPassword || String(newPassword).length < 8) {
    throw new ValidationError('New password must be at least 8 characters long.');
  }
  const res = await db.query('SELECT id, full_name, password_hash FROM users WHERE id = $1', [userId]);
  const user = res.rows[0];
  if (!user) throw new UnauthorizedError();

  const ok = await bcrypt.compare(String(currentPassword), user.password_hash);
  if (!ok) throw new ValidationError('Current password is incorrect.');

  const newHash = await bcrypt.hash(String(newPassword), 10);
  await db.withTransaction(async (client) => {
    await client.query(
      `UPDATE users SET password_hash = $2, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1`,
      [userId, newHash]
    );
    await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1', [userId]);
    await writeAuditLog(client, {
      actorId: userId,
      actorName: user.full_name,
      action: 'AUTH_PASSWORD_CHANGE',
      entityType: 'user',
      entityId: userId,
      summary: `${user.full_name} updated their password.`,
      ipAddress,
    });
  });
}

async function verifyManagerPin({ pin, action, reason = '', entityType = 'sale', entityId = null, requester, ipAddress = null }) {
  const rawPin = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(rawPin)) {
    throw new ValidationError('Enter a valid 4 to 8 digit Manager PIN.');
  }
  if (!action) throw new ValidationError('Approval action is required.');

  const res = await db.query(
    `SELECT u.id, u.full_name, u.manager_pin_hash, u.is_active, u.permission_overrides,
            r.role_key, r.permissions AS role_permissions
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.is_active = TRUE AND u.manager_pin_hash IS NOT NULL`
  );

  for (const candidate of res.rows) {
    const candidatePerms = resolvePermissions(candidate.role_permissions, candidate.permission_overrides);
    const candidateUser = { is_active: true, role_key: candidate.role_key, permissions: candidatePerms };
    if (!hasPermission(candidateUser, 'pos', 'approve_restricted')) continue;

    const match = await bcrypt.compare(rawPin, candidate.manager_pin_hash);
    if (!match) continue;

    await db.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO manager_approvals (action, requested_by, approved_by, entity_type, entity_id, reason)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [action, requester.id, candidate.id, entityType, entityId || null, reason || '']
      );
      await writeAuditLog(client, {
        actorId: requester.id,
        actorName: requester.full_name,
        approvedBy: candidate.id,
        action: 'MANAGER_PIN_APPROVED',
        entityType,
        entityId,
        summary: `${candidate.full_name} approved ${action} requested by ${requester.full_name}.`,
        afterState: { action, reason },
        ipAddress,
      });
    });

    const approvalToken = signApprovalToken({
      action,
      requested_by: requester.id,
      approved_by: candidate.id,
      approved_by_name: candidate.full_name,
      entity_id: entityId || null,
    });

    return {
      approvalToken,
      approvedBy: { id: candidate.id, full_name: candidate.full_name, role_key: candidate.role_key },
      action,
    };
  }

  throw new ForbiddenError('Invalid Manager PIN or insufficient approval authority.', 'INVALID_MANAGER_PIN');
}

const { requestPasswordReset, resetPasswordWithToken } = require('./password-reset.service');

async function updateOwnProfile(userId, payload = {}, ipAddress = null) {
  const existingRes = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
  const existing = existingRes.rows[0];
  if (!existing) throw new UnauthorizedError();

  const fullName = payload.full_name !== undefined ? String(payload.full_name || '').trim() : existing.full_name;
  if (!fullName) throw new ValidationError('Full name is required.');

  const email =
    payload.email !== undefined ? (payload.email ? String(payload.email).trim().toLowerCase() : null) : existing.email;
  const phone =
    payload.phone !== undefined ? (payload.phone ? String(payload.phone).trim() : null) : existing.phone;

  if (email) {
    const dup = await db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1', [email, userId]);
    if (dup.rows[0]) throw new ValidationError('Another staff account already uses that email.', 'DUPLICATE_EMAIL');
  }

  let pinHash = existing.manager_pin_hash;
  if (payload.manager_pin !== undefined && payload.manager_pin !== '') {
    if (!/^\d{4,8}$/.test(String(payload.manager_pin).trim())) {
      throw new ValidationError('Manager PIN must be 4 to 8 digits.');
    }
    pinHash = await bcrypt.hash(String(payload.manager_pin).trim(), 10);
  }

  return db.withTransaction(async (client) => {
    const upd = await client.query(
      `UPDATE users SET full_name = $2, email = $3, phone = $4, manager_pin_hash = $5, updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, full_name, email, phone, last_login_at, created_at, (manager_pin_hash IS NOT NULL) AS has_manager_pin`,
      [userId, fullName, email, phone, pinHash]
    );
    await writeAuditLog(client, {
      actorId: userId,
      actorName: fullName,
      action: 'AUTH_PROFILE_UPDATED',
      entityType: 'user',
      entityId: userId,
      summary: `${fullName} updated their profile details.`,
      ipAddress,
    });
    return upd.rows[0];
  });
}

module.exports = {
  loginUser,
  logoutSession,
  changeOwnPassword,
  updateOwnProfile,
  requestPasswordReset,
  resetPasswordWithToken,
  verifyManagerPin,
};

