import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 45_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:47231',
    viewport: { width: 1024, height: 768 },
  },
  webServer: {
    command: 'node server/index.js',
    url: 'http://127.0.0.1:47231/health',
    reuseExistingServer: true,
    timeout: 20_000,
    env: { PORT: '47231' },
  },
});
