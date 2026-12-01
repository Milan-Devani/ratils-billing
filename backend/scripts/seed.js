'use strict';

const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');

(async () => {
  try {
    await runMigrations();
    const res = await seedDatabase();
    console.log('Seed complete:', res);
    await closeDb();
    process.exit(0);
  } catch (err) {
    console.error('Seed failed:', err.message);
    await closeDb().catch(() => {});
    process.exit(1);
  }
})();
