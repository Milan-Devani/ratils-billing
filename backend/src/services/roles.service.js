'use strict';

const db = require('../db/postgres');
const { ROLE_KEYS, PERMISSION_CATEGORIES, sanitizePermissions } = require('../config/permissions');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ForbiddenError } = require('../utils/errors');

function slugifyRoleKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

function getPermissionSchema() {
  return PERMISSION_CATEGORIES;
}

async function listRoles() {
  const res = await db.query(
    `SELECT
       r.id, r.role_key, r.name, r.description, r.is_system, r.permissions, r.created_at, r.updated_at,
       COUNT(u.id)::int AS staff_count,
       COUNT(u.id) FILTER (WHERE u.is_active = TRUE)::int AS active_staff_count
     FROM roles r
     LEFT JOIN users u ON u.role_id = r.id
     GROUP BY r.id
     ORDER BY
       CASE r.role_key
         WHEN 'owner' THEN 1
         WHEN 'manager' THEN 2
         WHEN 'sales_staff' THEN 3
         WHEN 'inventory_staff' THEN 4
         ELSE 10
       END ASC,
       r.name ASC`
  );
  return res.rows;
}

async function createRole(payload = {}, actor) {
  if (!actor || actor.role_key !== ROLE_KEYS.OWNER) {
    throw new ForbiddenError('Only the Shop Owner can create roles.', 'OWNER_REQUIRED');
  }
  const name = String(payload.name || '').trim();
  if (!name || name.length < 2) throw new ValidationError('Role name must be at least 2 characters.');
  const roleKey = payload.role_key ? slugifyRoleKey(payload.role_key) : slugifyRoleKey(name);
  if (!roleKey || Object.values(ROLE_KEYS).includes(roleKey)) {
    throw new ValidationError('Choose a distinct role name not reserved by system roles.');
  }

  const dup = await db.query('SELECT id FROM roles WHERE role_key = $1 OR LOWER(name) = LOWER($2) LIMIT 1', [roleKey, name]);
  if (dup.rows[0]) throw new ValidationError('A role with that name already exists.', 'DUPLICATE_ROLE');

  const cleanPerms = sanitizePermissions(payload.permissions || {});
  const description = String(payload.description || '').trim();

  return db.withTransaction(async (client) => {
    const ins = await client.query(
      `INSERT INTO roles (role_key, name, description, is_system, permissions)
       VALUES ($1, $2, $3, FALSE, $4) RETURNING *`,
      [roleKey, name, description, JSON.stringify(cleanPerms)]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'ROLE_CREATED',
      entityType: 'role',
      entityId: ins.rows[0].id,
      summary: `Created custom role "${name}" (${roleKey}).`,
      afterState: { name, description, permissions: cleanPerms },
    });
    return { ...ins.rows[0], staff_count: 0, active_staff_count: 0 };
  });
}

async function updateRolePermissions(roleId, payloadOrPerms, actor) {
  if (actor && actor.role_key && actor.role_key !== ROLE_KEYS.OWNER) {
    throw new ForbiddenError('Only the Shop Owner can modify roles and permissions.', 'OWNER_REQUIRED');
  }
  const res = await db.query('SELECT * FROM roles WHERE id = $1', [roleId]);
  const role = res.rows[0];
  if (!role) throw new NotFoundError('Role not found.');
  if (role.role_key === ROLE_KEYS.OWNER) throw new ForbiddenError('Owner permissions cannot be restricted.');

  const isWrapped =
    payloadOrPerms && typeof payloadOrPerms === 'object' &&
    ('permissions' in payloadOrPerms || 'name' in payloadOrPerms || 'description' in payloadOrPerms);
  const rawPerms = isWrapped ? payloadOrPerms.permissions ?? role.permissions : payloadOrPerms;
  const cleanPerms = sanitizePermissions({ ...(role.permissions || {}), ...(rawPerms || {}) });
  const nextName = isWrapped && payloadOrPerms.name ? String(payloadOrPerms.name).trim() : role.name;
  const nextDesc =
    isWrapped && payloadOrPerms.description !== undefined ? String(payloadOrPerms.description || '').trim() : role.description;

  return db.withTransaction(async (client) => {
    const updated = await client.query(
      `UPDATE roles SET name = $2, description = $3, permissions = $4, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [roleId, nextName, nextDesc, JSON.stringify(cleanPerms)]
    );
    await writeAuditLog(client, {
      actorId: actor?.id || null,
      actorName: actor?.full_name || 'Owner',
      action: 'ROLE_UPDATED',
      entityType: 'role',
      entityId: roleId,
      summary: `Updated permissions for role ${nextName}.`,
      beforeState: role.permissions,
      afterState: cleanPerms,
    });
    return updated.rows[0];
  });
}

async function deleteRole(roleId, actor) {
  if (!actor || actor.role_key !== ROLE_KEYS.OWNER) {
    throw new ForbiddenError('Only the Shop Owner can delete custom roles.', 'OWNER_REQUIRED');
  }
  const res = await db.query('SELECT * FROM roles WHERE id = $1', [roleId]);
  const role = res.rows[0];
  if (!role) throw new NotFoundError('Role not found.');
  if (role.is_system) throw new ForbiddenError('Default system roles cannot be deleted.');
  const cntRes = await db.query('SELECT COUNT(*)::int AS cnt FROM users WHERE role_id = $1', [roleId]);
  if (Number(cntRes.rows[0].cnt) > 0) throw new ValidationError('Reassign staff members using this role before deleting it.');

  return db.withTransaction(async (client) => {
    await client.query('DELETE FROM roles WHERE id = $1', [roleId]);
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'ROLE_DELETED',
      entityType: 'role',
      entityId: roleId,
      summary: `Deleted custom role "${role.name}".`,
      beforeState: { name: role.name, permissions: role.permissions },
    });
    return { deleted: true, id: roleId };
  });
}

module.exports = { getPermissionSchema, listRoles, createRole, updateRolePermissions, deleteRole };
