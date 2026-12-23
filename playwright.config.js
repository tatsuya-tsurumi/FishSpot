// @ts-check
import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:31441';

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  // 1つのアプリを使うため、登録・ログインの試行回数制限も共有される。
  workers: 1,
  reporter: [['html', { open: 'never' }]],
  use: {
    baseURL,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node tests/e2e/server.js',
    url: baseURL,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
