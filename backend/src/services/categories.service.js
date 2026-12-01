'use strict';

const db = require('../db/postgres');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError, NotFoundError, ConflictError } = require('../utils/errors');

function slugify(text) {
  return (
    String(text || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `cat-${Date.now()}`
  );
}

async function listCategories(opts = {}) {
  const conds = [];
  const params = [];

  const status = opts.status || (opts.includeInactive ? 'all' : 'active');
  if (status === 'active') conds.push('c.is_active = TRUE');
  else if (status === 'inactive') conds.push('c.is_active = FALSE');

  if (opts.search) {
    params.push(`%${String(opts.search).trim()}%`);
    conds.push(`(c.name ILIKE $${params.length} OR c.description ILIKE $${params.length})`);
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const sortMap = {
    name_asc: 'c.name ASC',
    name_desc: 'c.name DESC',
    newest: 'c.created_at DESC',
    products_desc: 'product_count DESC, c.name ASC',
  };
  const orderBy = sortMap[opts.sort] || 'c.name ASC';

  const baseSelect = `
    SELECT
      c.*,
      p.name AS parent_name,
      (SELECT COUNT(*)::int FROM products pr WHERE pr.category_id = c.id AND pr.status <> 'archived') AS product_count,
      COALESCE(
        (SELECT json_agg(json_build_object(
           'id', ad.id, 'name', ad.name, 'code', ad.code, 'vertical', ad.vertical,
           'input_type', ad.input_type, 'options', ad.options, 'is_variant_axis', ad.is_variant_axis,
           'is_required', ca.is_required, 'sort_order', ca.sort_order
         ) ORDER BY ca.sort_order ASC, ad.sort_order ASC)
         FROM category_attributes ca
         JOIN attribute_definitions ad ON ad.id = ca.attribute_id
         WHERE ca.category_id = c.id AND ad.is_active = TRUE),
        '[]'::json
      ) AS attributes
    FROM categories c
    LEFT JOIN categories p ON p.id = c.parent_id
    ${where}
    ORDER BY ${orderBy}
  `;

  if (!opts.paginate && !opts.page) {
    const res = await db.query(baseSelect, params);
    return res.rows;
  }

  const page = Math.max(1, parseInt(opts.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(opts.limit, 10) || 20));
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM categories c ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);
  const pagedParams = [...params, limit, (page - 1) * limit];
  const rowsRes = await db.query(`${baseSelect} LIMIT $${pagedParams.length - 1} OFFSET $${pagedParams.length}`, pagedParams);
  return {
    items: rowsRes.rows,
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

async function saveCategory(id, payload = {}, actor) {
  const name = String(payload.name || '').trim();
  if (!name) throw new ValidationError('Category name is required.');

  const dupRes = await db.query(
    `SELECT id FROM categories WHERE LOWER(name) = LOWER($1)${id ? ' AND id <> $2' : ''} LIMIT 1`,
    id ? [name, id] : [name]
  );
  if (dupRes.rows[0]) throw new ConflictError(`Category "${name}" already exists.`, 'DUPLICATE_CATEGORY_NAME');

  const baseSlug = slugify(payload.slug || name);
  const slugDup = await db.query(
    `SELECT id FROM categories WHERE slug = $1${id ? ' AND id <> $2' : ''} LIMIT 1`,
    id ? [baseSlug, id] : [baseSlug]
  );
  const slug = slugDup.rows[0] ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;
  const parentId = payload.parent_id || null;
  if (id && parentId === id) throw new ValidationError('A category cannot be its own parent.');

  const defaultGst =
    payload.default_gst_rate !== undefined && payload.default_gst_rate !== '' && payload.default_gst_rate !== null
      ? Number(payload.default_gst_rate)
      : null;
  if (defaultGst !== null && (!Number.isFinite(defaultGst) || defaultGst < 0 || defaultGst > 100)) {
    throw new ValidationError('Default GST rate must be between 0 and 100.');
  }
  const imageUrl = String(payload.image_url || '').trim();

  return db.withTransaction(async (client) => {
    let category;
    if (!id) {
      const ins = await client.query(
        `INSERT INTO categories (name, slug, parent_id, description, image_url, default_gst_rate, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [name, slug, parentId, String(payload.description || '').trim(), imageUrl, defaultGst, payload.is_active !== false]
      );
      category = ins.rows[0];
    } else {
      const prevRes = await client.query('SELECT * FROM categories WHERE id = $1', [id]);
      if (!prevRes.rows[0]) throw new NotFoundError('Category not found.');
      const nextImg = payload.image_url !== undefined ? imageUrl : prevRes.rows[0].image_url;
      const upd = await client.query(
        `UPDATE categories SET
           name = $2, slug = $3, parent_id = $4, description = $5, image_url = $6,
           default_gst_rate = $7, is_active = $8, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id, name, slug, parentId, String(payload.description ?? prevRes.rows[0].description).trim(), nextImg, defaultGst, payload.is_active !== undefined ? Boolean(payload.is_active) : prevRes.rows[0].is_active]
      );
      category = upd.rows[0];
    }

    if (Array.isArray(payload.attribute_ids)) {
      await client.query('DELETE FROM category_attributes WHERE category_id = $1', [category.id]);
      for (let i = 0; i < payload.attribute_ids.length; i += 1) {
        const entry = payload.attribute_ids[i];
        const attrId = typeof entry === 'string' ? entry : entry.attribute_id || entry.id;
        const isReq = typeof entry === 'object' ? Boolean(entry.is_required) : false;
        if (!attrId) continue;
        await client.query(
          `INSERT INTO category_attributes (category_id, attribute_id, is_required, sort_order)
           VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [category.id, attrId, isReq, i]
        );
      }
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: id ? 'CATEGORY_UPDATED' : 'CATEGORY_CREATED',
      entityType: 'category',
      entityId: category.id,
      summary: `${id ? 'Updated' : 'Created'} category "${category.name}".`,
    });

    return category;
  });
}

async function setCategoryStatus(id, isActive, actor) {
  if (typeof isActive !== 'boolean') throw new ValidationError('Provide boolean is_active.');
  const upd = await db.query(
    'UPDATE categories SET is_active = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
    [id, isActive]
  );
  if (!upd.rows[0]) throw new NotFoundError('Category not found.');
  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: isActive ? 'CATEGORY_ACTIVATED' : 'CATEGORY_DEACTIVATED',
    entityType: 'category',
    entityId: id,
    summary: `${isActive ? 'Activated' : 'Deactivated'} category "${upd.rows[0].name}".`,
  });
  return upd.rows[0];
}

async function deleteCategory(id, actor, { reassignToCategoryId = null } = {}) {
  const catRes = await db.query('SELECT * FROM categories WHERE id = $1', [id]);
  const cat = catRes.rows[0];
  if (!cat) throw new NotFoundError('Category not found.');

  const used = await db.query(
    `SELECT COUNT(*)::int AS cnt FROM products WHERE category_id = $1 AND status <> 'archived'`,
    [id]
  );
  const depCount = Number(used.rows[0].cnt);

  if (depCount > 0 && !reassignToCategoryId) {
    throw new ConflictError(
      `Cannot delete "${cat.name}" because ${depCount} product(s) belong to it. Reassign those products to another category or deactivate the category instead.`,
      'CATEGORY_HAS_PRODUCTS',
      { product_count: depCount }
    );
  }

  return db.withTransaction(async (client) => {
    if (reassignToCategoryId) {
      if (reassignToCategoryId === id) {
        throw new ValidationError('Select a different target category for reassignment.');
      }
      const targetRes = await client.query('SELECT id, name FROM categories WHERE id = $1', [reassignToCategoryId]);
      if (!targetRes.rows[0]) throw new ValidationError('Target reassignment category not found.');
      await client.query('UPDATE products SET category_id = $2, updated_at = NOW() WHERE category_id = $1', [id, reassignToCategoryId]);
      await client.query('DELETE FROM categories WHERE id = $1', [id]);
      await writeAuditLog(client, {
        actorId: actor.id,
        actorName: actor.full_name,
        action: 'CATEGORY_REASSIGNED_AND_DELETED',
        entityType: 'category',
        entityId: id,
        summary: `Reassigned ${depCount} product(s) from "${cat.name}" to "${targetRes.rows[0].name}" and deleted "${cat.name}".`,
      });
      return { deleted: true, reassigned_count: depCount, reassigned_to: targetRes.rows[0].id };
    }

    await client.query('UPDATE products SET category_id = NULL WHERE category_id = $1', [id]);
    await client.query('DELETE FROM categories WHERE id = $1', [id]);
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CATEGORY_DELETED',
      entityType: 'category',
      entityId: id,
      summary: `Deleted unused category "${cat.name}".`,
    });
    return { deleted: true, reassigned_count: 0 };
  });
}

module.exports = { listCategories, saveCategory, setCategoryStatus, deleteCategory };
