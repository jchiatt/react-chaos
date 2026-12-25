// Runs the samples of the guides against ../src. See scripts/samples.mjs.
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { formFuzzCommands } from '../../src/forms';
import { reactChaos } from '../react-chaos.mjs';

const resolve = { alias: reactChaos, dedupe: ['react', 'react-dom'] };
const server = { fs: { allow: ['../..'] } };
const inBrowser = ['disaster-gallery/*.test.tsx', 'form-fuzz/*.test.tsx'];

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        server,
        test: {
          name: 'node',
          include: ['**/*.test.{ts,tsx}'],
          exclude: inBrowser,
        },
      },
      {
        resolve,
        server,
        test: {
          name: 'browser',
          include: inBrowser,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
            commands: formFuzzCommands,
          },
        },
      },
    ],
  },
});
