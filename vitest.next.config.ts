import { defineConfig } from 'vitest/config';

// `npm run test:next`: react-chaos/old-tab against two real builds of Next.js.
export default defineConfig({
  test: { include: ['test-old-tab/next/next.test.ts'] },
});
