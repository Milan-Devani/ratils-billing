import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5175',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node ../backend/scripts/start-e2e-server.js',
      url: 'http://127.0.0.1:5005/api/v1/health',
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: 'npx vite --port 5175 --host 127.0.0.1',
      url: 'http://127.0.0.1:5175',
      env: {
        VITE_API_PROXY_TARGET: 'http://127.0.0.1:5005',
      },
      reuseExistingServer: false,
      timeout: 30000,
    },
  ],
});
