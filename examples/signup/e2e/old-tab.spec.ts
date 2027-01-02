import { expect, test, type Browser, type Page } from '@playwright/test';
import { formatOldTab, runOldTab } from 'react-chaos/old-tab';

// Somebody fills in the form, Kiln puts a new version online, and then they
// want to read the rules, which their tab has not loaded yet.
async function readTheRules(browser: Browser, address: string) {
  const report = await runOldTab(browser, {
    open: async (page) => {
      await page.goto(address);
      await page.getByLabel('Your name').fill('Ann Lee');
      await page.getByLabel('Email').fill('ann@example.com');
    },
    action: (page) =>
      page.getByRole('button', { name: 'Read the club rules' }).click(),
    ready: (page) => page.getByRole('dialog', { name: 'Club rules' }),
    keep: (page) => [page.getByLabel('Your name'), page.getByLabel('Email')],
  });
  console.log(formatOldTab(report));
  return report;
}

test('mended: they read the rules, and the form is as they left it', async ({
  browser,
}) => {
  const report = await readTheRules(browser, '/?rules=mended');
  expect(report.ok, formatOldTab(report)).toBe(true);
  expect(report.rows.map((row) => row.reloads)).toEqual([1, 1, 1]);
});

test('mended: a switch of the Fuzz Lab changes nothing about it', async ({
  page,
}) => {
  await page.goto('/?rules=mended');
  await page.getByRole('button', { name: 'Fixed' }).first().click();
  expect(new URL(page.url()).search).toBe('?fixed=tip&rules=mended');
  await page.getByLabel('Your name').fill('Ann Lee');
  let gone = true;
  await page.route('**/assets/Rules-*.js', (route) =>
    gone ? route.fulfill({ status: 404 }) : route.fallback(),
  );
  page.on('domcontentloaded', () => (gone = false));
  await page.getByRole('button', { name: 'Read the club rules' }).click();
  await expect.poll(() => gone).toBe(false);
  await expect(page.getByLabel('Your name')).toHaveValue('Ann Lee');
});

test('planted: the page goes blank, and the form with it', async ({
  browser,
}) => {
  const report = await readTheRules(browser, '/');
  expect(report.problems).toEqual([]);
  expect(
    report.rows.map(({ deploy, outcome, findings }) => [
      deploy,
      outcome,
      ...findings.map(({ kind }) => kind),
    ]),
  ).toEqual([
    ['404', 'broken', 'stuck', 'lost', 'lost', 'blank'],
    ['page', 'broken', 'stuck', 'lost', 'lost', 'blank'],
    ['old page', 'unreached'],
  ]);
});

test('a visitor can try a deploy with both forms', async ({ page }) => {
  const deploy = async (form: Page) => {
    await form.getByLabel('Your name').fill('Ann Lee');
    await form.getByRole('button', { name: 'Deploy a new version' }).click();
    await expect(form.getByRole('status')).toContainText('an old one now');
    await form.getByRole('button', { name: 'Read the club rules' }).click();
  };
  await page.goto('/?rules=planted&deploy=try');
  await page.getByLabel('Your name').fill('Ann');

  // The other form opens beside this one, which stays as it is.
  const opened = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Try the mended form' }).click();
  const mended = await opened;
  await deploy(mended);
  await expect(mended.getByRole('status')).toContainText('loaded again');
  await expect(mended.getByLabel('Your name')).toHaveValue('Ann Lee');
  const read = mended.getByRole('button', { name: 'Read the club rules' });
  await read.click();
  const rules = mended.getByRole('dialog', { name: 'Club rules' });
  await expect(rules).toBeVisible();
  await rules.getByRole('button', { name: 'Close' }).click();

  // Whoever has the file already needs no other.
  await mended.getByRole('button', { name: 'Deploy a new version' }).click();
  await expect(mended.getByRole('status')).toContainText('already');
  await read.click();
  await expect(rules).toBeVisible();

  await expect(page.getByLabel('Your name')).toHaveValue('Ann');
  await deploy(page);
  await expect(page.locator('#root')).toBeEmpty();
});
