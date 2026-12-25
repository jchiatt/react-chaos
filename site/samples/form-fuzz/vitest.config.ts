import { playwright } from '@vitest/browser-playwright';
import { formFuzzCommands } from 'react-chaos/forms';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }, { browser: 'firefox' }],
      commands: formFuzzCommands,
    },
  },
});
