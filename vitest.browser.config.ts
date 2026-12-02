import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// The gallery's detectors read real layout, which jsdom does not have, so
// their tests run in Chromium: `npm run test:browser`.
export default defineConfig({
  test: {
    include: ['test/**/*.browser.{ts,tsx}'],
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: 'chromium' }],
      viewport: { width: 1280, height: 900 },
    },
  },
});
