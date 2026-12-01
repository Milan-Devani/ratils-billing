'use strict';

const bcrypt = require('bcryptjs');
const db = require('../db/postgres');
const { ROLE_KEYS, normalizeRoleKey, resolvePermissions, hasPermission } = require('../config/permissions');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ForbiddenError } = require('../utils/errors');
const rolesService = require('./roles.service');
const { issueAdminResetToken } = require('./password-reset.service');

function assertActorCanManageTargetRole(actor, targetRoleKey) {
  if (targetRoleKey === ROLE_KEYS.OWNER && actor?.role_key !== ROLE_KEYS.OWNER) {
    throw new ForbiddenError('Only the Shop Owner can create, modify, or assign Owner accounts.', 'OWNER_REQUIRED');
  }
}

function sanitizeOverridesForActor(overrides = {}, actor) {
  if (!overrides || typeof overrides !== 'object') return {};
  if (actor?.role_key === ROLE_KEYS.OWNER) return overrides;
  const filtered = {};
  for (const [mod, actions] of Object.entries(overrides)) {
    if (!actions || typeof actions !== 'object') continue;
    for (const [act, val] of Object.entries(actions)) {
      if (typeof val !== 'boolean') continue;
      if (val === true && !hasPermission(actor, mod, act)) {
        throw new ForbiddenError(`Cannot grant ${mod}.${act} permission you do not hold.`, 'PRIVILEGE_ESCALATION');
      }
      if (!filtered[mod]) filtered[mod] = {};
      filtered[mod][act] = val;
    }
  }
  return filtered;
}

async function listStaff(filters = {}) {
  const conds = [];
  const params = [];

  if (filters.role_id) {
    params.push(filters.role_id);
    conds.push(`u.role_id = $${params.length}`);
  }
  if (filters.status === 'active') {
    conds.push('u.is_active = TRUE');
  } else if (filters.status === 'inactive') {
    conds.push('u.is_active = FALSE');
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    conds.push(`(u.full_name ILIKE $${params.length} OR u.username ILIKE $${params.length} OR COALESCE(u.email,'') ILIKE $${params.length} OR COALESCE(u.phone,'') ILIKE $${params.length})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT
       u.id, u.username, u.full_name, u.email, u.phone, u.is_active,
       u.permission_overrides, u.max_discount_override, u.last_login_at, u.created_at, u.updated_at,
       (u.manager_pin_hash IS NOT NULL) AS has_manager_pin,
       r.id AS role_id, r.role_key, r.name AS role_name, r.permissions AS role_permissions,
       (SELECT COUNT(*)::int FROM user_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions_count
     FROM users u
     JOIN roles r ON r.id = u.role_id
     ${where}
     ORDER BY u.created_at ASC`,
    params
  );
  return res.rows.map((row) => ({
    ...row,
    effective_permissions: resolvePermissions(row.role_permissions, row.permission_overrides),
  }));
}

async function getStaffById(staffId) {
  const res = await db.query(
    `SELECT
       u.id, u.username, u.full_name, u.email, u.phone, u.is_active,
       u.permission_overrides, u.max_discount_override, u.last_login_at, u.created_at, u.updated_at,
       (u.manager_pin_hash IS NOT NULL) AS has_manager_pin,
       r.id AS role_id, r.role_key, r.name AS role_name, r.description AS role_description, r.permissions AS role_permissions
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1`,
    [staffId]
  );
  const row = res.rows[0];
  if (!row) throw new NotFoundError('Staff member not found.');

  const [sessionsRes, logsRes] = await Promise.all([
    db.query(
      `SELECT id, ip_address, user_agent, created_at, expires_at
       FROM user_sessions
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 10`,
      [staffId]
    ),
    db.query(
      `SELECT id, actor_name, action, entity_type, summary, created_at
       FROM audit_logs
       WHERE actor_id = $1 OR (entity_type = 'user' AND entity_id = $2)
       ORDER BY created_at DESC LIMIT 20`,
      [staffId, String(staffId)]
    ),
  ]);

  return {
    ...row,
    effective_permissions: resolvePermissions(row.role_permissions, row.permission_overrides),
    active_sessions: sessionsRes.rows,
    recent_activity: logsRes.rows,
  };
}

async function createStaff(payload, actor) {
  const username = String(payload.username || '').trim();
  const fullName = String(payload.full_name || '').trim();
  const password = String(payload.password || '');
  const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
  const phone = payload.phone ? String(payload.phone).trim() : null;

  if (!username || username.length < 3) throw new ValidationError('Username must be at least 3 characters.');
  if (!fullName) throw new ValidationError('Staff full name is required.');
  if (password.length < 8) throw new ValidationError('Password must be at least 8 characters.');

  const dupUser = await db.query('SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1', [username]);
  if (dupUser.rows[0]) throw new ValidationError('Username is already taken by another staff member.', 'DUPLICATE_USERNAME');
  if (email) {
    const dupEmail = await db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1', [email]);
    if (dupEmail.rows[0]) throw new ValidationError('Email is already assigned to another staff member.', 'DUPLICATE_EMAIL');
  }

  const targetRoleKey = normalizeRoleKey(payload.role_key || ROLE_KEYS.SALES_STAFF);
  const roleRes = payload.role_id
    ? await db.query('SELECT * FROM roles WHERE id = $1', [payload.role_id])
    : await db.query('SELECT * FROM roles WHERE role_key = $1', [targetRoleKey]);
  const role = roleRes.rows[0];
  if (!role) throw new ValidationError('Select a valid role.');

  assertActorCanManageTargetRole(actor, role.role_key);
  const safeOverrides = sanitizeOverridesForActor(payload.permission_overrides || {}, actor);

  const pwHash = await bcrypt.hash(password, 10);
  let pinHash = null;
  if (payload.manager_pin) {
    if (!/^\d{4,8}$/.test(String(payload.manager_pin).trim())) {
      throw new ValidationError('Manager PIN must be 4 to 8 digits.');
    }
    pinHash = await bcrypt.hash(String(payload.manager_pin).trim(), 10);
  }

  return db.withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO users
        (username, full_name, email, phone, password_hash, manager_pin_hash, role_id,
         permission_overrides, max_discount_override, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, username, full_name, email, phone, role_id, is_active, max_discount_override, created_at`,
      [
        username,
        fullName,
        email,
        phone,
        pwHash,
        pinHash,
        role.id,
        JSON.stringify(safeOverrides),
        payload.max_discount_override != null && payload.max_discount_override !== ''
          ? Number(payload.max_discount_override)
          : null,
        payload.is_active !== false,
      ]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'STAFF_CREATED',
      entityType: 'user',
      entityId: ins.rows[0].id,
      summary: `Created staff account ${fullName} (@${username}, role: ${role.name}).`,
      afterState: { username, full_name: fullName, email, role_key: role.role_key, is_active: ins.rows[0].is_active },
    });
    return { ...ins.rows[0], role_key: role.role_key, role_name: role.name };
  });
}

async function updateStaff(staffId, payload, actor) {
  const existingRes = await db.query(
    `SELECT u.*, r.role_key, r.name AS role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [staffId]
  );
  const existing = existingRes.rows[0];
  if (!existing) throw new NotFoundError('Staff member not found.');

  assertActorCanManageTargetRole(actor, existing.role_key);

  let nextRoleId = existing.role_id;
  let nextRoleKey = existing.role_key;
  let nextRoleName = existing.role_name;
  if (payload.role_id || payload.role_key) {
    const rr = payload.role_id
      ? await db.query('SELECT * FROM roles WHERE id = $1', [payload.role_id])
      : await db.query('SELECT * FROM roles WHERE role_key = $1', [normalizeRoleKey(payload.role_key)]);
    if (!rr.rows[0]) throw new ValidationError('Select a valid role.');
    nextRoleId = rr.rows[0].id;
    nextRoleKey = rr.rows[0].role_key;
    nextRoleName = rr.rows[0].name;
  }

  assertActorCanManageTargetRole(actor, nextRoleKey);

  const nextActive = payload.is_active !== undefined ? Boolean(payload.is_active) : existing.is_active;
  if (actor && staffId === actor.id && !nextActive) {
    throw new ForbiddenError('You cannot deactivate your own currently signed-in account.');
  }

  if (existing.role_key === ROLE_KEYS.OWNER && (!nextActive || nextRoleKey !== ROLE_KEYS.OWNER)) {
    const ownersRes = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.role_key = 'owner' AND u.is_active = TRUE AND u.id <> $1`,
      [staffId]
    );
    if (Number(ownersRes.rows[0].cnt) === 0) {
      throw new ForbiddenError('Cannot deactivate or demote the only active Shop Owner.');
    }
  }

  const nextEmail =
    payload.email !== undefined ? (payload.email ? String(payload.email).trim().toLowerCase() : null) : existing.email;
  if (nextEmail) {
    const dupEmail = await db.query('SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1', [nextEmail, staffId]);
    if (dupEmail.rows[0]) throw new ValidationError('Email is already assigned to another staff member.', 'DUPLICATE_EMAIL');
  }

  if (payload.password && String(payload.password).length < 8) {
    throw new ValidationError('Password must be at least 8 characters.');
  }
  const bumpAuth = Boolean(payload.password) || nextRoleId !== existing.role_id || !nextActive;
  const pwHash = payload.password ? await bcrypt.hash(String(payload.password), 10) : existing.password_hash;

  let pinHash = existing.manager_pin_hash;
  if (payload.manager_pin === null || payload.manager_pin === '') {
    pinHash = null;
  } else if (payload.manager_pin !== undefined) {
    if (!/^\d{4,8}$/.test(String(payload.manager_pin).trim())) {
      throw new ValidationError('Manager PIN must be 4 to 8 digits.');
    }
    pinHash = await bcrypt.hash(String(payload.manager_pin).trim(), 10);
  }

  const nextOverrides =
    payload.permission_overrides !== undefined
      ? sanitizeOverridesForActor(payload.permission_overrides, actor)
      : existing.permission_overrides || {};

  return db.withTransaction(async (client) => {
    const upd = await client.query(
      `UPDATE users SET
         full_name = $2, email = $3, phone = $4, password_hash = $5, manager_pin_hash = $6,
         role_id = $7, permission_overrides = $8, max_discount_override = $9,
         is_active = $10, auth_version = auth_version + $11, updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, full_name, email, phone, role_id, is_active, max_discount_override, updated_at`,
      [
        staffId,
        payload.full_name ? String(payload.full_name).trim() : existing.full_name,
        nextEmail,
        payload.phone !== undefined ? (payload.phone ? String(payload.phone).trim() : null) : existing.phone,
        pwHash,
        pinHash,
        nextRoleId,
        JSON.stringify(nextOverrides),
        payload.max_discount_override !== undefined
          ? (payload.max_discount_override === null || payload.max_discount_override === '' ? null : Number(payload.max_discount_override))
          : existing.max_discount_override,
        nextActive,
        bumpAuth ? 1 : 0,
      ]
    );
    if (bumpAuth && staffId !== actor?.id) {
      await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [staffId]);
    }
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'STAFF_UPDATED',
      entityType: 'user',
      entityId: staffId,
      summary: `Updated staff account ${upd.rows[0].full_name} (role: ${nextRoleName}, active: ${nextActive}).`,
      beforeState: { full_name: existing.full_name, role_key: existing.role_key, is_active: existing.is_active },
      afterState: { full_name: upd.rows[0].full_name, role_key: nextRoleKey, is_active: nextActive },
    });
    return { ...upd.rows[0], role_key: nextRoleKey, role_name: nextRoleName };
  });
}

async function listAuditLogs({ page = 1, limit = 50, entityType = '', action = '', search = '' } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const conds = [];
  const params = [];

  if (entityType) {
    params.push(entityType);
    conds.push(`entity_type = $${params.length}`);
  }
  if (action) {
    params.push(action);
    conds.push(`action = $${params.length}`);
  }
  if (search) {
    params.push(`%${search.trim()}%`);
    conds.push(`(summary ILIKE $${params.length} OR actor_name ILIKE $${params.length})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM audit_logs ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);

  params.push(l, (p - 1) * l);
  const rowsRes = await db.query(
    `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return {
    items: rowsRes.rows,
    meta: { page: p, limit: l, total, totalPages: Math.ceil(total / l) || 1 },
  };
}

async function setStaffStatus(staffId, isActive, actor) {
  if (typeof isActive !== 'boolean') {
    throw new ValidationError('Provide boolean is_active status.');
  }
  const existingRes = await db.query(
    `SELECT u.id, u.full_name, u.username, u.is_active, r.role_key
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [staffId]
  );
  const existing = existingRes.rows[0];
  if (!existing) throw new NotFoundError('Staff member not found.');

  assertActorCanManageTargetRole(actor, existing.role_key);
  if (actor && staffId === actor.id && !isActive) {
    throw new ForbiddenError('You cannot deactivate your own currently signed-in account.');
  }
  if (existing.role_key === ROLE_KEYS.OWNER && !isActive) {
    const ownersRes = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM users u JOIN roles r ON r.id = u.role_id
       WHERE r.role_key = 'owner' AND u.is_active = TRUE AND u.id <> $1`,
      [staffId]
    );
    if (Number(ownersRes.rows[0].cnt) === 0) {
      throw new ForbiddenError('Cannot deactivate the only active Shop Owner.');
    }
  }

  return db.withTransaction(async (client) => {
    const upd = await client.query(
      `UPDATE users SET is_active = $2, auth_version = auth_version + 1, updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, full_name, is_active, updated_at`,
      [staffId, isActive]
    );
    if (!isActive) {
      await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [staffId]);
    }
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: isActive ? 'STAFF_ACTIVATED' : 'STAFF_DEACTIVATED',
      entityType: 'user',
      entityId: staffId,
      summary: `${isActive ? 'Activated' : 'Deactivated'} staff account ${existing.full_name} (@${existing.username}).`,
      beforeState: { is_active: existing.is_active },
      afterState: { is_active: isActive },
    });
    return upd.rows[0];
  });
}

async function resetStaffPassword(staffId, payload = {}, actor, ipAddress = null) {
  const existingRes = await db.query(
    `SELECT u.id, u.username, u.full_name, u.is_active, r.role_key
     FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
    [staffId]
  );
  const existing = existingRes.rows[0];
  if (!existing) throw new NotFoundError('Staff member not found.');

  assertActorCanManageTargetRole(actor, existing.role_key);

  const newPassword = payload.new_password || payload.newPassword || '';
  const generateLink = Boolean(payload.generate_reset_link);

  if (!newPassword && !generateLink) {
    throw new ValidationError('Provide a new temporary password (min 8 chars) or request a one-time reset link.');
  }
  if (newPassword && String(newPassword).length < 8) {
    throw new ValidationError('Temporary password must be at least 8 characters long.');
  }

  const newHash = newPassword ? await bcrypt.hash(String(newPassword), 10) : null;

  return db.withTransaction(async (client) => {
    if (newHash) {
      await client.query(
        'UPDATE users SET password_hash = $2, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1',
        [staffId, newHash]
      );
    } else {
      await client.query('UPDATE users SET auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1', [staffId]);
    }

    if (staffId !== actor?.id) {
      await client.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [staffId]);
    }

    let tokenInfo = null;
    if (generateLink) {
      tokenInfo = await issueAdminResetToken(client, existing, actor, ipAddress);
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'STAFF_PASSWORD_RESET',
      entityType: 'user',
      entityId: staffId,
      summary: `Reset credentials for ${existing.full_name} (@${existing.username})${generateLink ? ' with one-time reset link' : ''}.`,
      ipAddress,
    });

    return {
      staff_id: staffId,
      username: existing.username,
      password_updated: Boolean(newHash),
      sessions_revoked: staffId !== actor?.id,
      ...(tokenInfo || {}),
    };
  });
}

module.exports = {
  ...rolesService,
  listStaff,
  getStaffById,
  createStaff,
  updateStaff,
  setStaffStatus,
  resetStaffPassword,
  listAuditLogs,
};

