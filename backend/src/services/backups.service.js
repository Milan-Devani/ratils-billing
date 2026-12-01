'use strict';

// Checksummed PostgreSQL logical backup export & all-or-nothing transactional restore.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db/postgres');
const { writeAuditLog } = require('../utils/audit');
const { ValidationError } = require('../utils/errors');

const BACKUPS_DIR = path.join(__dirname, '..', '..', 'backups');
fs.mkdirSync(BACKUPS_DIR, { recursive: true });

const SCHEMA_VERSION = '1.0.0';

// Ordered strictly by foreign-key parent -> child dependencies
const BACKUP_TABLES_ORDER = [
  'shop_settings',
  'roles',
  'users',
  'units',
  'tax_slabs',
  'payment_methods',
  'categories',
  'attribute_definitions',
  'category_attributes',
  'products',
  'product_variants',
  'variant_barcodes',
  'price_history',
  'customer_groups',
  'customers',
  'customer_ledger',
  'suppliers',
  'supplier_ledger',
  'invoice_sequences',
  'purchases',
  'purchase_items',
  'purchase_receipts',
  'purchase_receipt_items',
  'purchase_payments',
  'purchase_returns',
  'purchase_return_items',
  'stock_adjustments',
  'stock_adjustment_items',
  'stock_movements',
  'sales',
  'sale_items',
  'sale_payments',
  'credit_notes',
  'credit_note_items',
  'expense_categories',
  'expenses',
  'whatsapp_templates',
  'whatsapp_messages',
  'birthday_greetings_log',
  'manager_approvals',
  'audit_logs',
];

function computeTablesChecksum(tablesObj) {
  return crypto.createHash('sha256').update(JSON.stringify(tablesObj)).digest('hex');
}

async function createLogicalBackup(actor, backupType = 'manual') {
  const tables = {};
  const rowCounts = {};

  for (const table of BACKUP_TABLES_ORDER) {
    const orderClause = table === 'categories' ? ' ORDER BY parent_id NULLS FIRST' : '';
    const res = await db.query(`SELECT * FROM ${table}${orderClause}`);
    tables[table] = res.rows;
    rowCounts[table] = res.rows.length;
  }

  const checksum = computeTablesChecksum(tables);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `retail-pos-backup-${stamp}.json`;
  const payload = {
    format: 'retail-pos-pg-backup',
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    backupType,
    sha256Checksum: checksum,
    rowCounts,
    tables,
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const filePath = path.join(BACKUPS_DIR, backupName);
  fs.writeFileSync(filePath, jsonStr, 'utf8');

  const snapRes = await db.query(
    `INSERT INTO backup_snapshots
      (backup_name, backup_type, schema_version, row_counts, sha256_checksum, size_bytes, file_path, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      backupName,
      backupType,
      SCHEMA_VERSION,
      JSON.stringify(rowCounts),
      checksum,
      Buffer.byteLength(jsonStr, 'utf8'),
      filePath,
      actor?.id || null,
    ]
  );

  if (actor) {
    await writeAuditLog(db, {
      actorId: actor.id,
      actorName: actor.full_name,
      action: 'BACKUP_EXPORTED',
      entityType: 'backup',
      entityId: snapRes.rows[0].id,
      summary: `Created database backup ${backupName} (SHA-256: ${checksum.slice(0, 12)}...).`,
    });
  }

  return { snapshot: snapRes.rows[0], bundle: payload };
}

async function restoreLogicalBackup(bundle, actor) {
  if (!bundle || bundle.format !== 'retail-pos-pg-backup' || !bundle.tables) {
    throw new ValidationError('Invalid backup file format.');
  }
  const actualHash = computeTablesChecksum(bundle.tables);
  if (bundle.sha256Checksum && actualHash !== bundle.sha256Checksum) {
    throw new ValidationError('Backup SHA-256 checksum mismatch. File may be corrupted or modified.');
  }

  // Always take an automatic safety backup before wiping and restoring
  const preRestore = await createLogicalBackup(actor, 'pre_restore');

  await db.withTransaction(async (client) => {
    const activeSessionsRes = await client.query('SELECT * FROM user_sessions WHERE revoked_at IS NULL');
    await client.query('UPDATE backup_snapshots SET created_by = NULL');
    await client.query('DELETE FROM password_reset_tokens');
    await client.query('DELETE FROM user_sessions');

    const reverseTables = [...BACKUP_TABLES_ORDER].reverse();
    for (const table of reverseTables) {
      await client.query(`DELETE FROM ${table}`);
    }

    for (const table of BACKUP_TABLES_ORDER) {
      const rows = Array.isArray(bundle.tables[table]) ? bundle.tables[table] : [];
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        const values = cols.map((col) => {
          const val = row[col];
          if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
            return JSON.stringify(val);
          }
          return val;
        });
        const colList = cols.map((c) => `"${c}"`).join(', ');
        await client.query(`INSERT INTO ${table} (${colList}) VALUES (${placeholders})`, values);
      }
    }

    const restoredUserIds = new Set((bundle.tables.users || []).map((u) => u.id));
    for (const sess of activeSessionsRes.rows) {
      if (restoredUserIds.has(sess.user_id)) {
        await client.query(
          `INSERT INTO user_sessions (id, user_id, token_jti, ip_address, user_agent, expires_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
          [sess.id, sess.user_id, sess.token_jti, sess.ip_address, sess.user_agent, sess.expires_at, sess.created_at]
        );
      }
    }

    await writeAuditLog(client, {
      actorId: restoredUserIds.has(actor.id) ? actor.id : null,
      actorName: actor.full_name,
      action: 'BACKUP_RESTORED',
      entityType: 'backup',
      entityId: preRestore.snapshot.id,
      summary: `Restored shop database from backup (pre-restore safety backup: ${preRestore.snapshot.backup_name}).`,
    });
  });

  return {
    restored: true,
    preRestoreBackup: preRestore.snapshot.backup_name,
    rowCounts: bundle.rowCounts,
  };
}

async function listBackups() {
  const res = await db.query('SELECT * FROM backup_snapshots ORDER BY created_at DESC LIMIT 50');
  return res.rows;
}

module.exports = {
  createLogicalBackup,
  restoreLogicalBackup,
  listBackups,
  BACKUP_TABLES_ORDER,
};
