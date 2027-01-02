import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://localhost:4187';

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL },
  // The app as it is put online: only a build has files that a deploy replaces.
  webServer: {
    command: 'npm run build && npm run preview -- --port 4187 --strictPort',
    url: baseURL,
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
});
