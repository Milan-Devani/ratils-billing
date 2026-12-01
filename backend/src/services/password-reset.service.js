'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db/postgres');
const { writeAuditLog } = require('../utils/audit');
const { ForbiddenError, ValidationError } = require('../utils/errors');

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

async function requestPasswordReset({ identifier, ownerPin = '', ipAddress = null }) {
  const cleanId = String(identifier || '').trim();
  if (!cleanId) {
    throw new ValidationError('Enter your registered email, username, or mobile number.');
  }

  const res = await db.query(
    `SELECT u.id, u.username, u.full_name, u.email, u.is_active, u.manager_pin_hash, r.role_key
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE LOWER(u.username) = LOWER($1)
        OR (u.email IS NOT NULL AND LOWER(u.email) = LOWER($1))
        OR (u.phone IS NOT NULL AND u.phone = $1)
     LIMIT 1`,
    [cleanId]
  );

  const user = res.rows[0];
  const genericResponse = {
    accepted: true,
    delivery_mode: 'owner_or_email',
    expires_in_minutes: 30,
  };

  if (!user || !user.is_active) {
    return genericResponse;
  }

  let verifiedByOwnerPin = false;
  if (ownerPin) {
    if (user.role_key !== 'owner' || !user.manager_pin_hash) {
      throw new ForbiddenError('Owner PIN recovery is only available for the Shop Owner account.', 'INVALID_OWNER_PIN');
    }
    verifiedByOwnerPin = await bcrypt.compare(String(ownerPin).trim(), user.manager_pin_hash);
    if (!verifiedByOwnerPin) {
      throw new ForbiddenError('Invalid Owner PIN provided for recovery.', 'INVALID_OWNER_PIN');
    }
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await db.withTransaction(async (client) => {
    await client.query(
      'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [user.id]
    );
    await client.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, ip_address, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [user.id, tokenHash, ipAddress, expiresAt]
    );
    await writeAuditLog(client, {
      actorId: user.id,
      actorName: user.full_name,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: user.id,
      summary: `Password reset token requested for ${user.full_name} (${user.username}).`,
      ipAddress,
    });
  });

  if (verifiedByOwnerPin || process.env.NODE_ENV !== 'production') {
    return {
      accepted: true,
      delivery_mode: verifiedByOwnerPin ? 'owner_pin_verified' : 'development_token',
      reset_token: rawToken,
      expires_at: expiresAt,
      expires_in_minutes: 30,
    };
  }

  return genericResponse;
}

async function issueAdminResetToken(client, targetUser, actor, ipAddress = null) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

  await client.query(
    'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
    [targetUser.id]
  );
  await client.query(
    `INSERT INTO password_reset_tokens (user_id, token_hash, requested_by_user_id, ip_address, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [targetUser.id, tokenHash, actor.id, ipAddress, expiresAt]
  );
  return { reset_token: rawToken, expires_at: expiresAt };
}

async function resetPasswordWithToken({ token, newPassword, ipAddress = null }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken || cleanToken.length < 24) {
    throw new ValidationError('Invalid or missing password reset token.');
  }
  if (!newPassword || String(newPassword).length < 8) {
    throw new ValidationError('New password must be at least 8 characters long.');
  }

  const tokenHash = hashResetToken(cleanToken);
  const newHash = await bcrypt.hash(String(newPassword), 10);

  return db.withTransaction(async (client) => {
    const tokRes = await client.query(
      `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at, u.full_name, u.username, u.is_active
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = $1
       FOR UPDATE`,
      [tokenHash]
    );
    const row = tokRes.rows[0];
    if (!row || row.used_at || new Date(row.expires_at) <= new Date()) {
      throw new ValidationError('This password reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }
    if (!row.is_active) {
      throw new ForbiddenError('This staff account is deactivated.', 'ACCOUNT_DISABLED');
    }

    await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [row.id]);
    await client.query(
      'UPDATE users SET password_hash = $2, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1',
      [row.user_id, newHash]
    );
    await client.query(
      'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [row.user_id]
    );
    await writeAuditLog(client, {
      actorId: row.user_id,
      actorName: row.full_name,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'user',
      entityId: row.user_id,
      summary: `Password reset completed for ${row.full_name} (${row.username}); active sessions revoked.`,
      ipAddress,
    });
    return { username: row.username };
  });
}

module.exports = {
  hashResetToken,
  requestPasswordReset,
  issueAdminResetToken,
  resetPasswordWithToken,
};
