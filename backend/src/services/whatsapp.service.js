'use strict';

// Official Meta WhatsApp Cloud API backend integration.
// - Never simulates delivery when credentials are missing (returns honest unconfigured status).
// - Enforces customer opt-in consent and idempotency keys to prevent duplicate sends.
// - Failures never roll back completed POS sales.

const crypto = require('crypto');
const axios = require('axios');
const db = require('../db/postgres');
const { resolveWhatsappCredentials, getShopSettings } = require('./settings.service');
const { listBirthdays } = require('./customers.service');
const { ValidationError, NotFoundError } = require('../utils/errors');

function normalizeE164Digits(phone) {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`; // Default India +91 for 10-digit mobile numbers
  }
  if (/^[1-9]\d{9,14}$/.test(digits)) return digits;
  return '';
}

async function getWhatsappStatus() {
  const creds = await resolveWhatsappCredentials();
  const templatesRes = await db.query('SELECT * FROM whatsapp_templates ORDER BY is_default DESC, name ASC');
  return {
    enabled: creds.enabled,
    configured: creds.configured,
    publicConfig: creds.publicConfig || {},
    templates: templatesRes.rows,
    setupInstructions: [
      '1. Open Meta for Developers (developers.facebook.com) and create a Business App with WhatsApp product.',
      '2. Under WhatsApp -> API Setup, copy your Phone Number ID and WhatsApp Business Account (WABA) ID.',
      '3. Generate a System User permanent Access Token with whatsapp_business_messaging permission.',
      '4. Create & approve message templates (e.g. retail_invoice_receipt, customer_birthday_wish) in WhatsApp Manager.',
      '5. Paste Phone Number ID, WABA ID, and Access Token in Settings -> WhatsApp Cloud API.',
    ],
  };
}

async function uploadMediaPdfToMeta(creds, pdfBuffer, filename) {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('file', new Blob([pdfBuffer], { type: 'application/pdf' }), filename);
  form.append('type', 'application/pdf');

  const url = `https://graph.facebook.com/${creds.apiVersion}/${creds.phoneNumberId}/media`;
  const resp = await axios.post(url, form, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
    timeout: 25000,
    validateStatus: () => true,
  });
  if (resp.status >= 200 && resp.status < 300 && resp.data?.id) {
    return resp.data.id;
  }
  throw new Error(resp.data?.error?.message || `Meta media upload failed (HTTP ${resp.status})`);
}

async function dispatchWhatsappMessage({
  customerId = null,
  recipientPhone,
  recipientName = '',
  purpose = 'custom',
  templateName = '',
  languageCode = 'en',
  bodyVariables = [],
  pdfBuffer = null,
  pdfFilename = 'invoice.pdf',
  plainTextFallback = '',
  referenceType = '',
  referenceId = null,
  idempotencyKey,
  actor = null,
}) {
  const key = idempotencyKey || `${purpose}:${referenceId || recipientPhone}:${Date.now()}`;
  const existing = await db.query('SELECT * FROM whatsapp_messages WHERE idempotency_key = $1', [key]);
  if (existing.rows[0]) return { ...existing.rows[0], idempotentReplay: true };

  if (customerId) {
    const custRes = await db.query('SELECT whatsapp_opt_in FROM customers WHERE id = $1', [customerId]);
    if (custRes.rows[0] && custRes.rows[0].whatsapp_opt_in === false) {
      const skipped = await db.query(
        `INSERT INTO whatsapp_messages
          (customer_id, recipient_phone, recipient_name, purpose, template_name, language_code,
           reference_type, reference_id, payload_summary, status, error_code, error_message, idempotency_key, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'skipped_no_consent','NO_OPT_IN','Customer has not opted in to WhatsApp messages.',$10,$11)
         RETURNING *`,
        [customerId, recipientPhone || '', recipientName, purpose, templateName, languageCode, referenceType, referenceId, JSON.stringify({ bodyVariables }), key, actor?.id || null]
      );
      return skipped.rows[0];
    }
  }

  const creds = await resolveWhatsappCredentials();
  if (!creds.configured || !creds.enabled) {
    const unconf = await db.query(
      `INSERT INTO whatsapp_messages
        (customer_id, recipient_phone, recipient_name, purpose, template_name, language_code,
         reference_type, reference_id, payload_summary, status, error_code, error_message, idempotency_key, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'skipped_unconfigured','WHATSAPP_NOT_CONFIGURED','Meta WhatsApp Cloud API credentials are not configured.',$10,$11)
       RETURNING *`,
      [customerId, recipientPhone || '', recipientName, purpose, templateName, languageCode, referenceType, referenceId, JSON.stringify({ bodyVariables }), key, actor?.id || null]
    );
    return unconf.rows[0];
  }

  const toDigits = normalizeE164Digits(recipientPhone);
  if (!toDigits) {
    throw new ValidationError('Customer phone number is invalid for WhatsApp delivery.');
  }

  let status = 'failed';
  let providerMsgId = null;
  let errCode = '';
  let errMsg = '';

  try {
    const components = [];
    if (pdfBuffer) {
      const mediaId = await uploadMediaPdfToMeta(creds, pdfBuffer, pdfFilename);
      components.push({
        type: 'header',
        parameters: [{ type: 'document', document: { id: mediaId, filename: pdfFilename } }],
      });
    }
    if (bodyVariables.length) {
      components.push({
        type: 'body',
        parameters: bodyVariables.map((v) => ({ type: 'text', text: String(v ?? '') })),
      });
    }

    const requestBody = templateName
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: languageCode || 'en' },
            ...(components.length ? { components } : {}),
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'text',
          text: { body: plainTextFallback || bodyVariables.join(' ') },
        };

    const url = `https://graph.facebook.com/${creds.apiVersion}/${creds.phoneNumberId}/messages`;
    const resp = await axios.post(url, requestBody, {
      headers: { Authorization: `Bearer ${creds.accessToken}`, 'Content-Type': 'application/json' },
      timeout: 20000,
      validateStatus: () => true,
    });

    const wamid = resp.data?.messages?.[0]?.id;
    if (resp.status >= 200 && resp.status < 300 && wamid) {
      status = 'sent';
      providerMsgId = wamid;
    } else {
      errCode = String(resp.data?.error?.code || `HTTP_${resp.status}`);
      errMsg = resp.data?.error?.message || `Meta Cloud API rejected message (HTTP ${resp.status}).`;
    }
  } catch (err) {
    errCode = 'NETWORK_OR_API_ERROR';
    errMsg = err.message || 'Could not connect to Meta WhatsApp Cloud API.';
  }

  const ins = await db.query(
    `INSERT INTO whatsapp_messages
      (customer_id, recipient_phone, recipient_name, purpose, template_name, language_code,
       reference_type, reference_id, payload_summary, provider_message_id, status,
       error_code, error_message, idempotency_key, sent_at, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING *`,
    [
      customerId, toDigits, recipientName, purpose, templateName, languageCode,
      referenceType, referenceId, JSON.stringify({ bodyVariables, plainTextFallback }),
      providerMsgId, status, errCode, errMsg, key, status === 'sent' ? new Date() : null, actor?.id || null,
    ]
  );

  return ins.rows[0];
}


async function runBirthdayGreetings({ referenceDate = new Date(), actor = null } = {}) {
  const shop = await getShopSettings();
  const todaysCustomers = await listBirthdays({ daysAhead: 0, referenceDate });
  const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const year = new Date(ref.getTime() + 330 * 60 * 1000).getUTCFullYear();

  const tplRes = await db.query(
    `SELECT * FROM whatsapp_templates WHERE purpose = 'birthday_greeting' AND status = 'approved' ORDER BY is_default DESC LIMIT 1`
  );
  const templateName = shop.birthday_template_name || tplRes.rows[0]?.meta_template_name || 'customer_birthday_wish';
  const lang = tplRes.rows[0]?.language_code || 'en';
  const results = [];

  for (const cust of todaysCustomers) {
    if (cust.greeted_this_year || !cust.whatsapp_opt_in) continue;
    const msg = await dispatchWhatsappMessage({
      customerId: cust.id,
      recipientPhone: cust.phone,
      recipientName: cust.name,
      purpose: 'birthday_greeting',
      templateName,
      languageCode: lang,
      bodyVariables: [cust.name, shop.shop_name, shop.birthday_discount_note || 'Enjoy your special day!'],
      idempotencyKey: `birthday:${cust.id}:${year}`,
      actor,
    });
    if (msg.status === 'sent') {
      await db.query(
        `INSERT INTO birthday_greetings_log (customer_id, greeting_year, whatsapp_message_id, status)
         VALUES ($1, $2, $3, 'sent') ON CONFLICT (customer_id, greeting_year) DO NOTHING`,
        [cust.id, year, msg.id]
      );
    }
    results.push(msg);
  }
  return { processedCount: results.length, messages: results };
}

async function retryWhatsappMessage(messageId, actor) {
  const res = await db.query('SELECT * FROM whatsapp_messages WHERE id = $1', [messageId]);
  const prev = res.rows[0];
  if (!prev) throw new NotFoundError('WhatsApp message log not found.');
  if (['sent', 'delivered', 'read'].includes(prev.status)) {
    return { ...prev, alreadyDelivered: true };
  }
  const summary = prev.payload_summary || {};
  await db.query('UPDATE whatsapp_messages SET retry_count = retry_count + 1 WHERE id = $1', [messageId]);
  return dispatchWhatsappMessage({
    customerId: prev.customer_id,
    recipientPhone: prev.recipient_phone,
    recipientName: prev.recipient_name,
    purpose: prev.purpose,
    templateName: prev.template_name,
    languageCode: prev.language_code,
    bodyVariables: summary.bodyVariables || [],
    plainTextFallback: summary.plainTextFallback || '',
    referenceType: prev.reference_type,
    referenceId: prev.reference_id,
    idempotencyKey: `${prev.idempotency_key}:retry:${prev.retry_count + 1}`,
    actor,
  });
}


async function handleMetaWebhookPayload(body = {}, signatureHeader = '', rawBodyBuffer = null) {
  const creds = await resolveWhatsappCredentials();
  if (creds.appSecret && rawBodyBuffer) {
    const expected = 'sha256=' + crypto.createHmac('sha256', creds.appSecret).update(rawBodyBuffer).digest('hex');
    if (signatureHeader !== expected) throw new ValidationError('Invalid WhatsApp webhook signature.');
  }
  const entries = Array.isArray(body.entry) ? body.entry : [];
  let updatedCount = 0;
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      for (const st of change.value?.statuses || []) {
        if (!st.id || !st.status) continue;
        const nextStatus = ['sent', 'delivered', 'read', 'failed'].includes(st.status) ? st.status : null;
        if (!nextStatus) continue;
        const r = await db.query(
          `UPDATE whatsapp_messages SET
             status = $2::varchar,
             delivered_at = CASE WHEN $2::varchar = 'delivered' THEN NOW() ELSE delivered_at END,
             read_at = CASE WHEN $2::varchar = 'read' THEN NOW() ELSE read_at END,
             error_message = COALESCE($3, error_message),
             updated_at = NOW()
           WHERE provider_message_id = $1`,
          [st.id, nextStatus, st.errors?.[0]?.title || null]
        );
        updatedCount += r.rowCount || 0;
      }
    }
  }
  return { updatedCount };
}

async function listWhatsappLogs({ page = 1, limit = 50, status = '' } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  const params = [];
  const where = status ? (params.push(status), `WHERE status = $1`) : '';
  const countRes = await db.query(`SELECT COUNT(*)::int AS total FROM whatsapp_messages ${where}`, params);
  const total = Number(countRes.rows[0]?.total || 0);
  const listParams = [...params, l, (p - 1) * l];
  const rows = await db.query(
    `SELECT * FROM whatsapp_messages ${where} ORDER BY created_at DESC LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );
  return { items: rows.rows, meta: { page: p, limit: l, total, totalPages: Math.ceil(total / l) || 1 } };
}

async function saveWhatsappTemplate(payload = {}) {
  const res = await db.query(
    `INSERT INTO whatsapp_templates
      (purpose, name, meta_template_name, language_code, has_document_header, body_preview, variable_mapping, status, is_default)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (meta_template_name, language_code) DO UPDATE SET
       purpose = EXCLUDED.purpose, name = EXCLUDED.name, has_document_header = EXCLUDED.has_document_header,
       body_preview = EXCLUDED.body_preview, variable_mapping = EXCLUDED.variable_mapping,
       status = EXCLUDED.status, is_default = EXCLUDED.is_default, updated_at = NOW()
     RETURNING *`,
    [
      payload.purpose || 'custom', String(payload.name || '').trim(), String(payload.meta_template_name || '').trim(),
      payload.language_code || 'en', Boolean(payload.has_document_header), String(payload.body_preview || '').trim(),
      JSON.stringify(payload.variable_mapping || []), payload.status || 'approved', Boolean(payload.is_default),
    ]
  );
  return res.rows[0];
}

module.exports = {
  normalizeE164Digits,
  getWhatsappStatus,
  dispatchWhatsappMessage,
  runBirthdayGreetings,
  retryWhatsappMessage,
  handleMetaWebhookPayload,
  listWhatsappLogs,
  saveWhatsappTemplate,
};

