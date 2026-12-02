import { fileURLToPath } from 'node:url';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const src = (path: string) =>
  fileURLToPath(new URL(`../../src/${path}`, import.meta.url));

// The example runs react-chaos from this repository's source, so it always
// shows the current code and needs no build step. `dedupe` makes the library
// use this example's React: two copies would break hooks and context.
//
// The gallery reads real layout, so its test runs in Chromium (Vitest browser
// mode), not jsdom.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^react-chaos\/gallery$/, replacement: src('gallery/index.ts') },
      { find: /^react-chaos$/, replacement: src('index.ts') },
    ],
    dedupe: ['react', 'react-dom'],
  },
  server: {
    fs: { allow: ['../..'] },
  },
  // axe-core alone is a 660 kB chunk; the page loads it lazily.
  build: { chunkSizeWarningLimit: 700 },
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1280, height: 900 },
    },
  },
});
