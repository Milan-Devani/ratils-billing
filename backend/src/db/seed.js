'use strict';

const bcrypt = require('bcryptjs');
const db = require('./postgres');
const { SYSTEM_ROLES } = require('../config/permissions');
const {
  DEFAULT_UNITS,
  DEFAULT_TAX_SLABS,
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_ATTRIBUTES,
  DEFAULT_WHATSAPP_TEMPLATES,
} = require('./seed-defaults');

async function seedDatabase(options = {}) {
  return db.withTransaction(async (client) => {
    const shopName = options.shopName || process.env.SEED_SHOP_NAME || 'Shreeji Retail Mart';
    const shopState = options.shopState || process.env.SEED_SHOP_STATE || 'Maharashtra';
    const shopStateCode = options.shopStateCode || process.env.SEED_SHOP_STATE_CODE || '27';

    await client.query(
      `INSERT INTO shop_settings (id, shop_name, state, state_code)
       VALUES (1, $1, $2, $3)
       ON CONFLICT (id) DO NOTHING`,
      [shopName, shopState, shopStateCode]
    );

    const roleIds = {};
    for (const r of SYSTEM_ROLES) {
      const res = await client.query(
        `INSERT INTO roles (role_key, name, description, is_system, permissions)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (role_key) DO UPDATE
           SET description = EXCLUDED.description
         RETURNING id`,
        [r.role_key, r.name, r.description, r.is_system, JSON.stringify(r.permissions)]
      );
      roleIds[r.role_key] = res.rows[0].id;
    }

    for (const u of DEFAULT_UNITS) {
      await client.query(
        `INSERT INTO units (code, name, allow_decimal) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [u.code, u.name, u.allow_decimal]
      );
    }

    for (const t of DEFAULT_TAX_SLABS) {
      await client.query(
        `INSERT INTO tax_slabs (name, rate, cgst_rate, sgst_rate, igst_rate, is_default)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (name) DO NOTHING`,
        [t.name, t.rate, t.cgst, t.sgst, t.igst, t.is_default]
      );
    }

    for (const pm of DEFAULT_PAYMENT_METHODS) {
      await client.query(
        `INSERT INTO payment_methods (code, name, method_type, is_system, sort_order)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (code) DO NOTHING`,
        [pm.code, pm.name, pm.method_type, pm.is_system, pm.sort_order]
      );
    }

    for (const catName of DEFAULT_EXPENSE_CATEGORIES) {
      await client.query(
        `INSERT INTO expense_categories (name, is_system) VALUES ($1, TRUE)
         ON CONFLICT (name) DO NOTHING`,
        [catName]
      );
    }

    await client.query(
      `INSERT INTO customer_groups (name, discount_percent, description)
       VALUES ('Regular', 0, 'Standard retail customers'), ('VIP / Wholesale', 5, 'Repeat & wholesale buyers')
       ON CONFLICT (name) DO NOTHING`
    );

    for (const attr of DEFAULT_ATTRIBUTES) {
      await client.query(
        `INSERT INTO attribute_definitions (name, code, vertical, input_type, options, is_variant_axis, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (code) DO NOTHING`,
        [
          attr.name,
          attr.code,
          attr.vertical,
          attr.input_type,
          JSON.stringify(attr.options),
          attr.is_variant_axis !== false,
          attr.sort_order,
        ]
      );
    }

    for (const tpl of DEFAULT_WHATSAPP_TEMPLATES) {
      await client.query(
        `INSERT INTO whatsapp_templates
          (purpose, name, meta_template_name, language_code, has_document_header, body_preview, variable_mapping, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (meta_template_name, language_code) DO NOTHING`,
        [
          tpl.purpose,
          tpl.name,
          tpl.meta_template_name,
          tpl.language_code,
          tpl.has_document_header,
          tpl.body_preview,
          JSON.stringify(tpl.variable_mapping),
          tpl.is_default,
        ]
      );
    }

    const userCountRes = await client.query('SELECT COUNT(*)::int AS cnt FROM users');
    let seededOwner = false;
    if (Number(userCountRes.rows[0].cnt) === 0) {
      const ownerUsername = options.ownerUsername || process.env.SEED_OWNER_USERNAME || 'owner';
      const ownerEmail = options.ownerEmail || process.env.SEED_OWNER_EMAIL || 'owner@shop.local';
      const ownerPassword = options.ownerPassword || process.env.SEED_OWNER_PASSWORD || 'Owner@12345';
      const ownerName = options.ownerName || process.env.SEED_OWNER_NAME || 'Shop Owner';
      const ownerPin = options.ownerPin || process.env.SEED_OWNER_PIN || '1234';

      const pwHash = await bcrypt.hash(ownerPassword, 10);
      const pinHash = ownerPin ? await bcrypt.hash(String(ownerPin), 10) : null;

      await client.query(
        `INSERT INTO users (username, email, full_name, password_hash, manager_pin_hash, role_id, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
        [ownerUsername, ownerEmail, ownerName, pwHash, pinHash, roleIds.owner]
      );
      seededOwner = true;
    }

    return { roleIds, seededOwner };
  });
}

module.exports = { seedDatabase };
