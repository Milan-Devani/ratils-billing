'use strict';

const db = require('../db/postgres');
const { getEnv, encryptJsonSecret, decryptJsonSecret } = require('../config/env');
const { INDIAN_STATES, resolveStateCode, stateNameFromCode, validateGstin } = require('../domain/gst');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError } = require('../utils/errors');

async function getShopSettings() {
  const res = await db.query('SELECT * FROM shop_settings WHERE id = 1');
  const row = res.rows[0];
  if (!row) return null;
  const { whatsapp_config_encrypted, ...safeRow } = row;
  return { ...safeRow, indian_states: INDIAN_STATES };
}

async function updateShopSettings(payload = {}, actor) {
  const current = await getShopSettings();
  let stateCode = payload.state_code ? resolveStateCode(payload.state_code) : current.state_code;
  let stateName = payload.state ? String(payload.state).trim() : current.state;

  if (payload.state && !payload.state_code) {
    stateCode = resolveStateCode(payload.state) || stateCode;
  }
  if (stateCode && !stateName) stateName = stateNameFromCode(stateCode);

  let cleanGstin = payload.gstin !== undefined ? String(payload.gstin).trim().toUpperCase() : current.gstin;
  if (cleanGstin) {
    const v = validateGstin(cleanGstin, stateName);
    cleanGstin = v.clean;
    stateCode = v.stateCode;
    stateName = v.stateName;
  }

  const nextInvoiceTemplate = {
    ...(current.invoice_template_config || {}),
    ...(payload.invoice_template_config || {}),
  };
  const nextBarcodeConfig = {
    ...(current.barcode_label_config || {}),
    ...(payload.barcode_label_config || {}),
  };

  return db.withTransaction(async (client) => {
    await client.query(
      `UPDATE shop_settings SET
         shop_name = $1, legal_name = $2, business_type = $3, tagline = $4, logo_url = $5,
         address_line1 = $6, address_line2 = $7, city = $8, state = $9, state_code = $10,
         pincode = $11, phone = $12, alt_phone = $13, email = $14, website = $15,
         gst_enabled = $16, gstin = $17, gst_registration_type = $18,
         currency_code = $19, currency_symbol = $20, timezone = $21,
         invoice_prefix = $22, credit_note_prefix = $23, purchase_prefix = $24, barcode_prefix = $25,
         round_off_enabled = $26, allow_negative_stock_global = $27,
         max_staff_discount_percent = $28, manager_max_discount_percent = $29,
         min_margin_percent = $30, below_cost_policy = $31, duplicate_customer_policy = $32,
         upi_vpa = $33, invoice_template_config = $34, barcode_label_config = $35,
         birthday_automation_enabled = $36, birthday_send_hour = $37,
         birthday_template_name = $38, birthday_discount_note = $39, updated_at = NOW()
       WHERE id = 1`,
      [
        String(payload.shop_name ?? current.shop_name).trim(),
        String(payload.legal_name ?? current.legal_name).trim(),
        payload.business_type ?? current.business_type,
        String(payload.tagline ?? current.tagline).trim(),
        String(payload.logo_url ?? current.logo_url).trim(),
        String(payload.address_line1 ?? current.address_line1).trim(),
        String(payload.address_line2 ?? current.address_line2).trim(),
        String(payload.city ?? current.city).trim(),
        stateName,
        stateCode || '27',
        String(payload.pincode ?? current.pincode).trim(),
        String(payload.phone ?? current.phone).trim(),
        String(payload.alt_phone ?? current.alt_phone).trim(),
        String(payload.email ?? current.email).trim(),
        String(payload.website ?? current.website).trim(),
        payload.gst_enabled !== undefined ? Boolean(payload.gst_enabled) : current.gst_enabled,
        cleanGstin,
        payload.gst_registration_type ?? current.gst_registration_type,
        payload.currency_code ?? current.currency_code,
        payload.currency_symbol ?? current.currency_symbol,
        payload.timezone ?? current.timezone,
        String(payload.invoice_prefix ?? current.invoice_prefix).trim().toUpperCase() || 'INV',
        String(payload.credit_note_prefix ?? current.credit_note_prefix).trim().toUpperCase() || 'CN',
        String(payload.purchase_prefix ?? current.purchase_prefix).trim().toUpperCase() || 'PUR',
        String(payload.barcode_prefix ?? current.barcode_prefix).trim() || '200',
        payload.round_off_enabled !== undefined ? Boolean(payload.round_off_enabled) : current.round_off_enabled,
        payload.allow_negative_stock_global !== undefined ? Boolean(payload.allow_negative_stock_global) : current.allow_negative_stock_global,
        Number(payload.max_staff_discount_percent ?? current.max_staff_discount_percent),
        Number(payload.manager_max_discount_percent ?? current.manager_max_discount_percent),
        Number(payload.min_margin_percent ?? current.min_margin_percent),
        payload.below_cost_policy ?? current.below_cost_policy,
        payload.duplicate_customer_policy ?? current.duplicate_customer_policy,
        String(payload.upi_vpa ?? current.upi_vpa).trim(),
        JSON.stringify(nextInvoiceTemplate),
        JSON.stringify(nextBarcodeConfig),
        payload.birthday_automation_enabled !== undefined ? Boolean(payload.birthday_automation_enabled) : current.birthday_automation_enabled,
        Number(payload.birthday_send_hour ?? current.birthday_send_hour),
        String(payload.birthday_template_name ?? current.birthday_template_name).trim(),
        String(payload.birthday_discount_note ?? current.birthday_discount_note).trim(),
      ]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'SETTINGS_UPDATED',
      entityType: 'shop_settings',
      entityId: '1',
      summary: `${actor.full_name} updated shop settings.`,
    });
    return getShopSettings();
  });
}

async function resolveWhatsappCredentials() {
  const res = await db.query(
    'SELECT whatsapp_enabled, whatsapp_config_encrypted, whatsapp_public_config FROM shop_settings WHERE id = 1'
  );
  const row = res.rows[0] || {};
  const decrypted = decryptJsonSecret(row.whatsapp_config_encrypted);
  const pub = row.whatsapp_public_config || {};
  const { whatsappEnv } = getEnv();

  const accessToken = decrypted.access_token || whatsappEnv.accessToken || '';
  const phoneNumberId = pub.phone_number_id || whatsappEnv.phoneNumberId || '';
  const wabaId = pub.waba_id || whatsappEnv.wabaId || '';
  const apiVersion = pub.api_version || whatsappEnv.apiVersion || 'v21.0';
  const webhookVerifyToken = decrypted.webhook_verify_token || whatsappEnv.webhookVerifyToken || '';
  const appSecret = decrypted.app_secret || whatsappEnv.appSecret || '';
  const enabled = Boolean(row.whatsapp_enabled) || Boolean(whatsappEnv.accessToken && whatsappEnv.phoneNumberId);
  const configured = Boolean(accessToken && phoneNumberId);

  return {
    enabled,
    configured,
    accessToken,
    phoneNumberId,
    wabaId,
    apiVersion,
    webhookVerifyToken,
    appSecret,
    publicConfig: pub,
  };
}

async function updateWhatsappConfig(payload = {}, actor) {
  const res = await db.query(
    'SELECT whatsapp_enabled, whatsapp_config_encrypted, whatsapp_public_config FROM shop_settings WHERE id = 1'
  );
  const row = res.rows[0] || {};
  const prevSecrets = decryptJsonSecret(row.whatsapp_config_encrypted);
  const prevPublic = row.whatsapp_public_config || {};

  const nextSecrets = {
    access_token: payload.access_token !== undefined && payload.access_token !== ''
      ? String(payload.access_token).trim()
      : (payload.clear_secrets ? '' : prevSecrets.access_token || ''),
    webhook_verify_token: payload.webhook_verify_token !== undefined && payload.webhook_verify_token !== ''
      ? String(payload.webhook_verify_token).trim()
      : (payload.clear_secrets ? '' : prevSecrets.webhook_verify_token || ''),
    app_secret: payload.app_secret !== undefined && payload.app_secret !== ''
      ? String(payload.app_secret).trim()
      : (payload.clear_secrets ? '' : prevSecrets.app_secret || ''),
  };

  const nextPublic = {
    phone_number_id: String(payload.phone_number_id ?? prevPublic.phone_number_id ?? '').trim(),
    waba_id: String(payload.waba_id ?? prevPublic.waba_id ?? '').trim(),
    api_version: String(payload.api_version ?? prevPublic.api_version ?? 'v21.0').trim() || 'v21.0',
    sender_display_phone: String(payload.sender_display_phone ?? prevPublic.sender_display_phone ?? '').trim(),
  };

  if (!/^v\d+\.\d+$/.test(nextPublic.api_version)) {
    throw new ValidationError('Meta Graph API version must match format v21.0.');
  }

  const encrypted = encryptJsonSecret(nextSecrets);
  const enabled = payload.whatsapp_enabled !== undefined ? Boolean(payload.whatsapp_enabled) : Boolean(row.whatsapp_enabled);

  await db.withTransaction(async (client) => {
    await client.query(
      `UPDATE shop_settings
       SET whatsapp_enabled = $1, whatsapp_config_encrypted = $2, whatsapp_public_config = $3, updated_at = NOW()
       WHERE id = 1`,
      [enabled, encrypted, JSON.stringify(nextPublic)]
    );
    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'WHATSAPP_CONFIG_UPDATED',
      entityType: 'shop_settings',
      entityId: '1',
      summary: `${actor.full_name} updated Meta WhatsApp Cloud API settings.`,
    });
  });

  const creds = await resolveWhatsappCredentials();
  return {
    whatsapp_enabled: creds.enabled,
    configured: creds.configured,
    public_config: nextPublic,
    secrets_set: {
      access_token: Boolean(creds.accessToken),
      webhook_verify_token: Boolean(creds.webhookVerifyToken),
      app_secret: Boolean(creds.appSecret),
    },
  };
}


async function listReferenceLookups() {
  const [unitsRes, taxesRes, payRes] = await Promise.all([
    db.query('SELECT * FROM units WHERE is_active = TRUE ORDER BY name ASC'),
    db.query('SELECT * FROM tax_slabs WHERE is_active = TRUE ORDER BY rate ASC'),
    db.query('SELECT * FROM payment_methods WHERE is_active = TRUE ORDER BY sort_order ASC, name ASC'),
  ]);
  return {
    units: unitsRes.rows,
    taxSlabs: taxesRes.rows,
    paymentMethods: payRes.rows,
    indianStates: INDIAN_STATES,
  };
}

async function savePaymentMethod(payload = {}, actor) {
  const code = String(payload.code || payload.name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_');
  const name = String(payload.name || '').trim();
  if (!code || !name) throw new ValidationError('Payment method name is required.');
  const res = await db.query(
    `INSERT INTO payment_methods (code, name, method_type, is_active, sort_order)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, method_type = EXCLUDED.method_type, is_active = EXCLUDED.is_active
     RETURNING *`,
    [code, name, payload.method_type || 'other', payload.is_active !== false, Number(payload.sort_order) || 10]
  );
  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: 'PAYMENT_METHOD_SAVED',
    entityType: 'payment_method',
    entityId: res.rows[0].id,
    summary: `Saved payment method ${name}.`,
  });
  return res.rows[0];
}

async function saveTaxSlab(payload = {}, actor) {
  const name = String(payload.name || '').trim();
  const rate = Number(payload.rate);
  if (!name || !Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new ValidationError('Valid tax slab name and rate (0-100%) are required.');
  }
  const half = Math.round((rate / 2) * 100) / 100;
  const res = await db.query(
    `INSERT INTO tax_slabs (name, rate, cgst_rate, sgst_rate, igst_rate, cess_rate, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (name) DO UPDATE
       SET rate = EXCLUDED.rate, cgst_rate = EXCLUDED.cgst_rate, sgst_rate = EXCLUDED.sgst_rate,
           igst_rate = EXCLUDED.igst_rate, cess_rate = EXCLUDED.cess_rate, is_active = EXCLUDED.is_active
     RETURNING *`,
    [name, rate, half, rate - half, rate, Number(payload.cess_rate) || 0, payload.is_active !== false]
  );
  await writeAuditLog(db, {
    actorId: actor.id,
    actorName: actor.full_name,
    action: 'TAX_SLAB_SAVED',
    entityType: 'tax_slab',
    entityId: res.rows[0].id,
    summary: `Saved tax slab ${name} (${rate}%).`,
  });
  return res.rows[0];
}

module.exports = {
  getShopSettings,
  updateShopSettings,
  resolveWhatsappCredentials,
  updateWhatsappConfig,
  listReferenceLookups,
  savePaymentMethod,
  saveTaxSlab,
};

