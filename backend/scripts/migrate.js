'use strict';

const { runMigrations } = require('../src/db/migrator');
const { closeDb } = require('../src/db/postgres');

(async () => {
  try {
    const res = await runMigrations();
    console.log(`Migrations complete: ${res.appliedCount} applied (${res.totalFiles} total files).`);
    if (res.applied.length) {
      console.log('Applied:', res.applied.join(', '));
    }
    await closeDb();
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err.message);
    await closeDb().catch(() => {});
    process.exit(1);
  }
})();
