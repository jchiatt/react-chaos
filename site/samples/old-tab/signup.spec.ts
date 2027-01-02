import { expect, test } from '@playwright/test';
import { formatOldTab, runOldTab } from 'react-chaos/old-tab';

test('the rules open in an old tab', async ({ browser }) => {
  const report = await runOldTab(browser, {
    open: async (page) => {
      await page.goto('/examples/signup');
      await page.getByLabel('Your name').fill('Ann Lee');
    },
    action: (page) =>
      page.getByRole('button', { name: 'Read the club rules' }).click(),
    ready: (page) => page.getByRole('dialog', { name: 'Club rules' }),
    keep: (page) => page.getByLabel('Your name'),
  });

  expect(report.ok, formatOldTab(report)).toBe(true);
});
