'use strict';

const db = require('../db/postgres');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError } = require('../utils/errors');

async function listAttributes({ vertical = '', includeInactive = false } = {}) {
  const conds = [];
  const params = [];
  if (!includeInactive) conds.push('is_active = TRUE');
  if (vertical) {
    params.push(vertical);
    conds.push(`vertical = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT * FROM attribute_definitions ${where} ORDER BY sort_order ASC, name ASC`,
    params
  );
  return res.rows;
}

async function saveAttribute(id, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  if (!name) throw new ValidationError('Attribute name is required.');
  const code = String(payload.code || name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_');
  const options = Array.isArray(payload.options)
    ? [...new Set(payload.options.map((o) => String(o).trim()).filter(Boolean))]
    : [];

  let row;
  if (!id) {
    const ins = await db.query(
      `INSERT INTO attribute_definitions
        (name, code, vertical, input_type, options, unit_label, is_variant_axis, is_active, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        name,
        code,
        payload.vertical || 'custom',
        payload.input_type || 'select',
        JSON.stringify(options),
        String(payload.unit_label || '').trim(),
        payload.is_variant_axis !== false,
        payload.is_active !== false,
        Number(payload.sort_order) || 50,
      ]
    );
    row = ins.rows[0];
  } else {
    const upd = await db.query(
      `UPDATE attribute_definitions SET
         name = $2, vertical = $3, input_type = $4, options = $5, unit_label = $6,
         is_variant_axis = $7, is_active = $8, sort_order = $9, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        id,
        name,
        payload.vertical || 'custom',
        payload.input_type || 'select',
        JSON.stringify(options),
        String(payload.unit_label || '').trim(),
        payload.is_variant_axis !== false,
        payload.is_active !== false,
        Number(payload.sort_order) || 50,
      ]
    );
    if (!upd.rows[0]) throw new NotFoundError('Attribute not found.');
    row = upd.rows[0];
  }

  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: id ? 'ATTRIBUTE_UPDATED' : 'ATTRIBUTE_CREATED',
    entityType: 'attribute',
    entityId: row.id,
    summary: `${id ? 'Updated' : 'Created'} attribute "${row.name}".`,
  });
  return row;
}

async function deleteAttribute(id, actor) {
  const upd = await db.query(
    'UPDATE attribute_definitions SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING *',
    [id]
  );
  if (!upd.rows[0]) throw new NotFoundError('Attribute not found.');
  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: 'ATTRIBUTE_ARCHIVED',
    entityType: 'attribute',
    entityId: id,
    summary: `Deactivated attribute "${upd.rows[0].name}".`,
  });
  return upd.rows[0];
}

module.exports = { listAttributes, saveAttribute, deleteAttribute };
