import { playwright } from '@vitest/browser-playwright';
import { defineConfig, type Plugin } from 'vitest/config';

// Slow resources for the settle tests: a webfont and an image that answer
// only after 600 ms (the image with a 404).
const slowResources: Plugin = {
  name: 'slow-resources',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/__slow/font.woff2')) {
        setTimeout(() => {
          res.setHeader('Content-Type', 'font/woff2');
          res.end('not a font');
        }, 600);
      } else if (req.url?.startsWith('/__slow/late.png')) {
        setTimeout(() => {
          res.statusCode = 404;
          res.end();
        }, 600);
      } else next();
    });
  },
};

// The gallery's detectors read real layout, which jsdom does not have, so
// their tests run in Chromium: `npm run test:browser`.
export default defineConfig({
  plugins: [slowResources],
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
