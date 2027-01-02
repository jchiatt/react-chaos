import { defineConfig } from '@playwright/test';

/** Runs the guide's test against the built site, which has the signup example. */
export default defineConfig({
  testDir: '../../samples/old-tab',
  use: { baseURL: process.env.SITE },
});
