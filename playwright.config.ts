import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run the Vite dev server against a local PeerJS signaling server (proxied at
 * /peerjs through the dev server, see vite.config.ts), so they don't depend on 0.peerjs.com.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['list']] : 'list',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    ...(process.env.E2E_ALL_BROWSERS
      ? [
          { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } },
          { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
        ]
      : []),
  ],
  webServer: [
    {
      command: 'node scripts/local-peer-server.cjs',
      url: 'http://127.0.0.1:9000/',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        VITE_PEERJS_HOST: '127.0.0.1',
        VITE_PEERJS_PORT: '5173',
        VITE_PEERJS_PATH: '/',
        PEERJS_SERVER_PORT: '9000',
      },
    },
  ],
});
