'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./postgres');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', '..', 'supabase', 'migrations');

async function ensureMigrationsTable() {
  await db.execSqlScript(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) PRIMARY KEY,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function listMigrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
}

async function runMigrations() {
  await ensureMigrationsTable();
  const files = listMigrationFiles();
  const existingRes = await db.query('SELECT version, checksum FROM schema_migrations');
  const appliedMap = new Map(existingRes.rows.map((r) => [r.version, r.checksum]));

  const newlyApplied = [];
  for (const filename of files) {
    const fullPath = path.join(MIGRATIONS_DIR, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');

    if (appliedMap.has(filename)) {
      continue;
    }

    await db.withTransaction(async (client) => {
      if (typeof client.exec === 'function') {
        await client.exec(sql);
      } else {
        await client.query(sql);
      }
      await client.query(
        'INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
        [filename, checksum]
      );
    });
    newlyApplied.push(filename);
  }

  return {
    totalFiles: files.length,
    appliedCount: newlyApplied.length,
    applied: newlyApplied,
  };
}

module.exports = { runMigrations, listMigrationFiles, MIGRATIONS_DIR };
