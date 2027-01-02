import { playwright } from '@vitest/browser-playwright';
import { defineConfig, type Plugin } from 'vitest/config';
import type { BrowserCommand } from 'vitest/node';
import { formFuzzCommands } from './src/forms';

// Resources for the image and settle tests: a healthy SVG, and a webfont
// and an image that answer only after 600 ms (the image with a 404).
const slowResources: Plugin = {
  name: 'slow-resources',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/__slow/font.woff2')) {
        setTimeout(() => {
          res.setHeader('Content-Type', 'font/woff2');
          res.end('not a font');
        }, 600);
      } else if (req.url?.startsWith('/__ok.svg')) {
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
        );
      } else if (req.url?.startsWith('/__slow/late.png')) {
        setTimeout(() => {
          res.statusCode = 404;
          res.end();
        }, 600);
      } else next();
    });
  },
};

// Forms tests only: catch native form posts before they reach the network.
interface Route {
  request(): { method(): string };
  fulfill(response: { status: number; body: string }): Promise<void>;
}
interface Page {
  route(url: string, handler: (route: Route) => Promise<void>): Promise<void>;
}
const posts = new WeakMap<object, string[]>();
const pageOf = (context: object) => (context as { page: Page }).page;
const interceptCommands: Record<string, BrowserCommand<[]>> = {
  async armIntercept(context) {
    const page = pageOf(context);
    const seen: string[] = [];
    posts.set(page, seen);
    await page.route('**/__form_fuzz_intercept__*', (route) => {
      seen.push(route.request().method());
      return route.fulfill({ status: 200, body: 'intercepted' });
    });
  },
  async interceptedRequests(context) {
    return posts.get(pageOf(context)) ?? [];
  },
};

// Tests that need a real browser: `npm run test:browser` runs every project,
// `-- --project gallery`, `-- --project forms` or `-- --project old-tab` one.
export default defineConfig({
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react-dom/server',
      'zod',
      'valibot',
      'arktype',
    ],
  },
  test: {
    projects: [
      {
        // The gallery's detectors read real layout, which jsdom does not
        // have, so their tests run in Chromium.
        extends: true,
        plugins: [slowResources],
        test: {
          name: 'gallery',
          include: ['test/**/*.browser.{ts,tsx}'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'chromium' }],
            viewport: { width: 1280, height: 900 },
          },
        },
      },
      {
        // react-chaos/forms types into real inputs, in Chromium and Firefox.
        extends: true,
        test: {
          name: 'forms',
          testTimeout: 120_000,
          include: ['test-browser/**/*.test.{ts,tsx}'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }, { browser: 'firefox' }],
            commands: { ...formFuzzCommands, ...interceptCommands },
          },
        },
      },
      {
        // react-chaos/old-tab drives Playwright from Node, in all three browsers.
        test: {
          name: 'old-tab',
          environment: 'node',
          // More than any run may take, so that a slow one still gives its report.
          testTimeout: 90_000,
          hookTimeout: 60_000,
          // They mostly wait.
          maxConcurrency: 6,
          include: ['test-old-tab/*.test.ts'],
        },
      },
    ],
  },
});
