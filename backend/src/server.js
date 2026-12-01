'use strict';

const { getEnv } = require('./config/env');
const { runMigrations } = require('./db/migrator');
const { seedDatabase } = require('./db/seed');
const { closeDb } = require('./db/postgres');
const { createApp } = require('./app');
const settingsService = require('./services/settings.service');
const whatsappService = require('./services/whatsapp.service');

async function startServer() {
  const env = getEnv();
  await runMigrations();
  await seedDatabase();

  const app = createApp();

  // Hourly check for opt-in customer birthday automation (idempotent per customer per year)
  const birthdayTimer = setInterval(async () => {
    try {
      const shop = await settingsService.getShopSettings();
      if (!shop?.birthday_automation_enabled) return;
      const istHour = new Date(Date.now() + 330 * 60 * 1000).getUTCHours();
      if (istHour === Number(shop.birthday_send_hour ?? 9)) {
        await whatsappService.runBirthdayGreetings();
      }
    } catch (err) {
      console.warn('[Birthday Scheduler]', err.message);
    }
  }, 60 * 60 * 1000);
  birthdayTimer.unref?.();

  const server = app.listen(env.port, env.host, () => {
    console.log(`Retail POS API listening on http://${env.host}:${env.port}/api/v1 (${env.nodeEnv})`);
  });

  const shutdown = async () => {
    clearInterval(birthdayTimer);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start Retail POS API:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
