'use strict';

const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const { Pool, types } = require('pg');
const { getEnv } = require('../config/env');

// Parse PostgreSQL INT8 (20) and NUMERIC (1700) to JS numbers when safe,
// preserving exact minor-unit math in domain services.
types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));

const txContext = new AsyncLocalStorage();
let activeBackend = null; // { mode: 'pg' | 'pglite', pool?, pglite?, txQueue }

function normalizePgliteRow(row, fields) {
  if (!row || !fields) return row;
  const out = { ...row };
  for (const f of fields) {
    // NUMERIC OID = 1700, INT8 OID = 20
    if ((f.dataTypeID === 1700 || f.dataTypeID === 20) && out[f.name] !== null && out[f.name] !== undefined) {
      const n = Number(out[f.name]);
      if (Number.isFinite(n)) out[f.name] = n;
    }
  }
  return out;
}

async function initDb(customOptions = {}) {
  if (activeBackend) return activeBackend;
  const env = getEnv();
  const databaseUrl = customOptions.databaseUrl ?? env.databaseUrl;

  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: env.databasePoolMax,
      ssl: env.databaseSsl
        ? { rejectUnauthorized: env.databaseSslRejectUnauthorized }
        : false,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    });
    await pool.query('SELECT 1');
    activeBackend = { mode: 'pg', pool };
    return activeBackend;
  }

  if (env.isProd) {
    throw new Error('DATABASE_URL is required in production.');
  }

  const { PGlite } = require('@electric-sql/pglite');
  const dataDir = customOptions.pgliteDataDir ?? env.pgliteDataDir;
  if (dataDir !== 'memory://' && !dataDir.startsWith('memory://')) {
    fs.mkdirSync(path.resolve(dataDir), { recursive: true });
  }
  const pglite = new PGlite(dataDir === 'memory://' ? undefined : dataDir);
  await pglite.waitReady;

  activeBackend = {
    mode: 'pglite',
    pglite,
    txMutex: Promise.resolve(),
  };
  return activeBackend;
}

async function runPgliteQuery(pglite, text, params = []) {
  const res = await pglite.query(text, params);
  const rows = (res.rows || []).map((r) => normalizePgliteRow(r, res.fields));
  return {
    rows,
    rowCount: res.affectedRows ?? rows.length,
  };
}

async function query(text, params = []) {
  const activeClient = txContext.getStore();
  if (activeClient) {
    return activeClient.query(text, params);
  }
  const backend = await initDb();
  if (backend.mode === 'pg') {
    return backend.pool.query(text, params);
  }
  await backend.txMutex;
  return runPgliteQuery(backend.pglite, text, params);
}

async function execSqlScript(sqlText) {
  const activeClient = txContext.getStore();
  if (activeClient && typeof activeClient.exec === 'function') {
    return activeClient.exec(sqlText);
  }
  const backend = await initDb();
  if (backend.mode === 'pg') {
    return backend.pool.query(sqlText);
  }
  await backend.txMutex;
  return backend.pglite.exec(sqlText);
}

async function withTransaction(workFn) {
  const existingClient = txContext.getStore();
  if (existingClient) {
    return workFn(existingClient);
  }

  const backend = await initDb();

  if (backend.mode === 'pg') {
    const client = await backend.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await txContext.run(client, () => workFn(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Serialize transactions cleanly on embedded single-connection PostgreSQL
  const prev = backend.txMutex;
  let releaseMutex;
  backend.txMutex = new Promise((resolve) => {
    releaseMutex = resolve;
  });
  await prev;

  const clientAdapter = {
    query: (text, params = []) => runPgliteQuery(backend.pglite, text, params),
    exec: (sql) => backend.pglite.exec(sql),
  };

  try {
    await backend.pglite.exec('BEGIN');
    const result = await txContext.run(clientAdapter, () => workFn(clientAdapter));
    await backend.pglite.exec('COMMIT');
    return result;
  } catch (error) {
    await backend.pglite.exec('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    releaseMutex();
  }
}

async function checkHealth() {
  const started = Date.now();
  const backend = await initDb();
  await query('SELECT 1 AS ok');
  return {
    connected: true,
    engine: backend.mode === 'pg' ? 'supabase-postgresql' : 'postgresql-embedded',
    latencyMs: Date.now() - started,
  };
}

async function closeDb() {
  if (!activeBackend) return;
  const current = activeBackend;
  activeBackend = null;
  if (current.mode === 'pg' && current.pool) {
    await current.pool.end();
  } else if (current.mode === 'pglite' && current.pglite) {
    await current.pglite.close();
  }
}

module.exports = {
  initDb,
  query,
  execSqlScript,
  withTransaction,
  checkHealth,
  closeDb,
};
