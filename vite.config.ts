import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * When the e2e suite points the app at a local PeerJS signaling server
 * (VITE_PEERJS_HOST set, see playwright.config.ts), the /peerjs path (HTTP + WebSocket)
 * is proxied through the dev server so the browser talks to the page's own origin.
 * WebKit refuses insecure cross-origin ws:// even to loopback.
 */
const peerPort = process.env.PEERJS_SERVER_PORT ?? '9000';

export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 },
  server: {
    host: '127.0.0.1',
    proxy: process.env.VITE_PEERJS_HOST
      ? { '/peerjs': { target: `http://127.0.0.1:${peerPort}`, ws: true } }
      : undefined,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    testTimeout: 60_000,
  },
});
