import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { formFuzzCommands } from '../src/forms';
import { reactChaos } from './react-chaos.mjs';

// The examples' sources are run here too. They have no packages of their own
// installed, so whatever they import comes from the site's.
const resolve = {
  alias: reactChaos,
  dedupe: ['react', 'react-dom', 'react-error-boundary', 'zod', 'axe-core'],
};
const server = { fs: { allow: ['..'] } };

export default defineConfig({
  test: {
    // React logs every crash a boundary catches, and here they are all on purpose.
    silent: 'passed-only',
    provide: { updateOutputs: !!process.env.UPDATE_OUTPUTS },
    projects: [
      {
        resolve,
        server,
        test: {
          name: 'page',
          environment: 'jsdom',
          include: ['test/**/*.test.{ts,tsx}'],
          exclude: ['test/**/*.browser.test.tsx', 'test/built/**'],
        },
      },
      {
        // What `npm run build` made: run that first.
        test: {
          name: 'built',
          include: ['test/built/*.test.ts'],
          testTimeout: 90_000,
          hookTimeout: 60_000,
        },
      },
      {
        resolve,
        server,
        test: {
          name: 'browser',
          include: ['test/**/*.browser.test.tsx'],
          testTimeout: 180_000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
            viewport: { width: 1280, height: 900 },
            commands: formFuzzCommands,
          },
        },
      },
    ],
  },
});
