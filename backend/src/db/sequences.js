'use strict';

// Atomic sequential document numbering inside PostgreSQL transactions.
// Format: <PREFIX>-<FY>-<000001> (e.g., INV-2627-000001, CN-2627-000001).

function getIndianFiscalPeriod(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  // Shift to IST (UTC+5:30) for accurate fiscal boundary on Mar 31 / Apr 1
  const istMs = d.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth(); // 0-indexed; April = 3
  const startYear = month >= 3 ? year : year - 1;
  const endYear = startYear + 1;
  return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
}

async function nextDocumentNumber(client, docType, rawPrefix, dateInput = new Date(), padding = 6) {
  const cleanPrefix = String(rawPrefix || docType || 'DOC')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const fy = getIndianFiscalPeriod(dateInput);
  const sequenceKey = `${docType}:${fy}`;

  const res = await client.query(
    `INSERT INTO invoice_sequences (sequence_key, prefix, fiscal_period, last_value, padding, updated_at)
     VALUES ($1, $2, $3, 1, $4, NOW())
     ON CONFLICT (sequence_key)
     DO UPDATE SET
       prefix = EXCLUDED.prefix,
       last_value = invoice_sequences.last_value + 1,
       updated_at = NOW()
     RETURNING last_value, padding`,
    [sequenceKey, cleanPrefix, fy, padding]
  );

  const seq = Number(res.rows[0].last_value);
  const pad = Number(res.rows[0].padding) || padding;
  return `${cleanPrefix}-${fy}-${String(seq).padStart(pad, '0')}`;
}

module.exports = { getIndianFiscalPeriod, nextDocumentNumber };
