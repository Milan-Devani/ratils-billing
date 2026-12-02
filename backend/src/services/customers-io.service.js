'use strict';

const db = require('../db/postgres');
const { validateGstin, resolveStateCode, stateNameFromCode } = require('../domain/gst');
const { normalizePhoneInput, validateOptionalEmail, validateOptionalDob } = require('./customers.service');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError } = require('../utils/errors');

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseCustomerCsvText(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new ValidationError('CSV must contain a header row and at least one customer row.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return lines.slice(1).map((line) => {
    const vals = parseCsvLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function getCustomerImportCsvTemplate() {
  const headers = [
    'name', 'phone', 'email', 'date_of_birth', 'address', 'city', 'state', 'pincode',
    'company_name', 'gstin', 'notes', 'status',
  ];
  const sample1 = [
    'Ananya Deshpande', '9820112233', 'ananya@example.com', '1992-08-14',
    '12 MG Road', 'Pune', 'Maharashtra', '411001', '', '', 'Regular silk saree buyer', 'active',
  ];
  const sample2 = [
    'Shree Ganesh Textiles', '9825445566', '', '',
    'Ring Road Textile Market', 'Surat', 'Gujarat', '395002', 'Shree Ganesh Textiles Pvt Ltd', '24AABCS1429B1Z1', 'B2B wholesale buyer', 'active',
  ];
  return [headers, sample1, sample2].map((r) => r.map(csvEscape).join(',')).join('\n') + '\n';
}

async function exportCustomersCsv(filters = {}) {
  const conds = [];
  const params = [];
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conds.push(`c.status = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    const idx = params.length;
    conds.push(`(c.name ILIKE $${idx} OR c.phone ILIKE $${idx} OR c.email ILIKE $${idx} OR c.company_name ILIKE $${idx} OR c.gstin ILIKE $${idx})`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT
       c.name, c.phone, COALESCE(c.email, '') AS email,
       COALESCE(TO_CHAR(c.date_of_birth, 'YYYY-MM-DD'), '') AS date_of_birth,
       c.address, c.city, c.state, c.pincode, c.company_name, c.gstin,
       c.outstanding_balance, c.total_spent, c.total_visits, c.notes, c.status,
       TO_CHAR(c.created_at, 'YYYY-MM-DD') AS created_date
     FROM customers c
     ${where}
     ORDER BY LOWER(c.name) ASC`,
    params
  );

  const headers = [
    'name', 'phone', 'email', 'date_of_birth', 'address', 'city', 'state', 'pincode',
    'company_name', 'gstin', 'outstanding_balance', 'total_spent', 'total_visits', 'notes', 'status', 'created_date',
  ];
  const lines = [headers.join(',')];
  for (const r of res.rows) {
    lines.push(headers.map((h) => csvEscape(r[h])).join(','));
  }
  return lines.join('\n') + '\n';
}

async function previewCustomerImportRows(rawRows = []) {
  if (!Array.isArray(rawRows) || !rawRows.length) {
    throw new ValidationError('Provide at least one customer row to preview or import.');
  }

  const [shopRes, existingRes] = await Promise.all([
    db.query('SELECT duplicate_customer_policy FROM shop_settings WHERE id = 1'),
    db.query('SELECT id, name, phone, LOWER(email) AS email_lower, gstin FROM customers'),
  ]);
  const policy = shopRes.rows[0]?.duplicate_customer_policy || 'phone_unique';

  const dbByPhone = new Map();
  const dbByEmail = new Map();
  const dbByGstin = new Map();
  for (const c of existingRes.rows) {
    if (c.phone) dbByPhone.set(normalizePhoneInput(c.phone), c);
    if (c.email_lower) dbByEmail.set(c.email_lower, c);
    if (c.gstin) dbByGstin.set(String(c.gstin).toUpperCase(), c);
  }

  const filePhones = new Map();
  const fileEmails = new Map();
  const fileGstins = new Map();

  const evaluated = rawRows.map((raw, idx) => {
    const rowNumber = idx + 1;
    const errors = [];
    const name = String(raw.name || raw.customer_name || '').trim();
    const phone = normalizePhoneInput(raw.phone || raw.mobile || '');
    const emailRaw = String(raw.email || '').trim().toLowerCase();
    const dobRaw = String(raw.date_of_birth || raw.dob || '').trim();
    const gstinRaw = String(raw.gstin || '').trim().toUpperCase();
    let stateName = String(raw.state || '').trim();
    let stateCode = resolveStateCode(raw.state_code || stateName);
    if (stateCode && !stateName) stateName = stateNameFromCode(stateCode);

    if (!name) errors.push('Customer name is required.');
    if (!phone || !/^\d{10,15}$/.test(phone)) {
      errors.push('Phone number must contain 10 to 15 digits.');
    }
    if (emailRaw) {
      const emailErr = validateOptionalEmail(emailRaw);
      if (emailErr) errors.push(emailErr);
    }
    if (dobRaw) {
      const dobErr = validateOptionalDob(dobRaw);
      if (dobErr) errors.push(dobErr);
    }

    let cleanGstin = '';
    if (gstinRaw) {
      try {
        const gv = validateGstin(gstinRaw, stateName);
        cleanGstin = gv.clean;
        stateCode = gv.stateCode;
        stateName = gv.stateName;
      } catch (err) {
        errors.push(err.message || 'Invalid GSTIN.');
      }
    }

    let duplicateReason = '';
    let matchedCustomer = null;
    if (policy !== 'allow' && phone && /^\d{10,15}$/.test(phone)) {
      if (filePhones.has(phone)) {
        duplicateReason = `Duplicate phone in CSV (same as row ${filePhones.get(phone)}).`;
      } else if (dbByPhone.has(phone)) {
        const m = dbByPhone.get(phone);
        matchedCustomer = { id: m.id, name: m.name, phone: m.phone };
        duplicateReason = `Phone already registered to "${m.name}".`;
      }
      filePhones.set(phone, rowNumber);
    }

    if (!duplicateReason && policy === 'phone_or_email_unique' && emailRaw) {
      if (fileEmails.has(emailRaw)) {
        duplicateReason = `Duplicate email in CSV (same as row ${fileEmails.get(emailRaw)}).`;
      } else if (dbByEmail.has(emailRaw)) {
        const m = dbByEmail.get(emailRaw);
        matchedCustomer = { id: m.id, name: m.name, phone: m.phone };
        duplicateReason = `Email already registered to "${m.name}".`;
      }
      fileEmails.set(emailRaw, rowNumber);
    }

    if (!duplicateReason && cleanGstin) {
      if (fileGstins.has(cleanGstin)) {
        duplicateReason = `Duplicate GSTIN in CSV (same as row ${fileGstins.get(cleanGstin)}).`;
      } else if (dbByGstin.has(cleanGstin)) {
        const m = dbByGstin.get(cleanGstin);
        matchedCustomer = { id: m.id, name: m.name, phone: m.phone };
        duplicateReason = `GSTIN already registered to "${m.name}".`;
      }
      fileGstins.set(cleanGstin, rowNumber);
    }

    const status = errors.length > 0 ? 'invalid' : duplicateReason ? 'duplicate' : 'valid';
    if (duplicateReason) errors.push(duplicateReason);

    return {
      rowNumber,
      status,
      errors,
      matchedCustomer,
      normalized: {
        name,
        phone,
        email: emailRaw || null,
        date_of_birth: dobRaw || null,
        address: String(raw.address || '').trim(),
        city: String(raw.city || '').trim(),
        state: stateName,
        state_code: stateCode || '',
        pincode: String(raw.pincode || '').trim(),
        company_name: String(raw.company_name || '').trim(),
        gstin: cleanGstin,
        notes: String(raw.notes || '').trim(),
        status: raw.status === 'inactive' ? 'inactive' : 'active',
      },
    };
  });

  const validCount = evaluated.filter((r) => r.status === 'valid').length;
  const invalidCount = evaluated.filter((r) => r.status === 'invalid').length;
  const duplicateCount = evaluated.filter((r) => r.status === 'duplicate').length;

  return {
    totalRows: evaluated.length,
    validCount,
    invalidCount,
    duplicateCount,
    rows: evaluated,
  };
}

async function importCustomersFromRows(rawRows = [], actor, options = {}) {
  const preview = await previewCustomerImportRows(rawRows);
  const rejectedRows = preview.rows
    .filter((r) => r.status !== 'valid')
    .map((r) => ({ row: r.rowNumber, status: r.status, name: r.normalized.name, phone: r.normalized.phone, errors: r.errors }));

  const importValidOnly = Boolean(options.import_valid_only === true || options.mode === 'valid_only');

  if (rejectedRows.length > 0 && !importValidOnly) {
    throw new ValidationError(
      `Customer CSV contains ${preview.invalidCount} invalid and ${preview.duplicateCount} duplicate row(s). Review errors before importing.`,
      'IMPORT_VALIDATION_FAILED',
      rejectedRows
    );
  }

  const validRows = preview.rows.filter((r) => r.status === 'valid');
  if (!validRows.length) {
    throw new ValidationError('No valid customer rows remain to import.', 'IMPORT_VALIDATION_FAILED', rejectedRows);
  }

  const created = await db.withTransaction(async (client) => {
    const out = [];
    for (const r of validRows) {
      const n = r.normalized;
      const ins = await client.query(
        `INSERT INTO customers
          (name, phone, email, date_of_birth, company_name, gstin, gst_type,
           address, city, state, state_code, pincode, notes, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [
          n.name, n.phone, n.email, n.date_of_birth, n.company_name, n.gstin,
          n.gstin ? 'regular' : 'consumer',
          n.address, n.city, n.state, n.state_code, n.pincode, n.notes, n.status, actor.id,
        ]
      );
      out.push(ins.rows[0]);
    }

    await writeAuditLog(client, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'CUSTOMERS_CSV_IMPORTED',
      entityType: 'customer',
      summary: `Imported ${out.length} customer(s) via CSV (${rejectedRows.length} rejected).`,
    });

    return out;
  });

  return {
    importedCount: created.length,
    rejectedCount: rejectedRows.length,
    rejectedRows,
    items: created,
  };
}

module.exports = {
  parseCustomerCsvText,
  getCustomerImportCsvTemplate,
  exportCustomersCsv,
  previewCustomerImportRows,
  importCustomersFromRows,
};


