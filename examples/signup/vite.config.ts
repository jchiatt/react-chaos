import { fileURLToPath } from 'node:url';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { formFuzzCommands } from '../../src/forms';

// The example runs react-chaos from this repository's source, so it always
// shows the current code and needs no build step. `dedupe` keeps one React.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^react-chaos\/forms$/,
        replacement: fileURLToPath(
          new URL('../../src/forms.ts', import.meta.url),
        ),
      },
    ],
    dedupe: ['react', 'react-dom'],
  },
  server: {
    fs: { allow: ['../..'] },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react-dom/server',
      'zod',
      'vitest-browser-react',
    ],
  },
  test: {
    include: ['src/**/*.test.tsx'], // e2e/ is Playwright's
    testTimeout: 180_000,
    // Real browsers, driven by Playwright: jsdom would describe a browser nobody uses.
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }, { browser: 'firefox' }],
      commands: formFuzzCommands,
    },
  },
});
