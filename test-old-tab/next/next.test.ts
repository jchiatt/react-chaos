// runOldTab gives Next.js a page of HTML where a real new build would answer
// with page data of its own, and says that Next then loads the whole page.
// Here two real builds take turns on one port, and both have to end alike. If
// a new Next does something else, this fails: mend the rule in src/oldTab.ts.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { formatOldTab, runOldTab, type OldTabOptions } from '../../src/old-tab';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const port = 4719;
const at = `http://localhost:${port}`;
const next = (build: string) => ({
  cwd,
  env: {
    ...process.env,
    NODE_ENV: 'production' as const,
    NEXT_PUBLIC_BUILD: build,
    NEXT_TELEMETRY_DISABLED: '1',
  },
});
const bin = 'node_modules/next/dist/bin/next';

let browser: Browser;
let server: ChildProcess | undefined;

async function stop() {
  if (!server || server.exitCode !== null) return;
  const over = new Promise((done) => server!.once('exit', done));
  server.kill();
  await over;
}
async function serve(build: string) {
  await stop();
  server = spawn('node', [bin, 'start', '-p', `${port}`], {
    ...next(build),
    stdio: 'ignore',
  });
  await expect
    .poll(
      () =>
        fetch(at)
          .then((answer) => answer.text())
          .catch(() => ''),
      { timeout: 20_000 },
    )
    .toContain(`build <!-- -->${build}`);
}

beforeAll(async () => {
  for (const build of ['old', 'new']) {
    const { status, stdout, stderr } = spawnSync('node', [bin, 'build'], {
      ...next(build),
      encoding: 'utf8',
    });
    if (status !== 0) throw new Error(stdout + stderr);
  }
  const { version } = JSON.parse(
    readFileSync(`${cwd}node_modules/next/package.json`, 'utf8'),
  );
  console.log(`Next.js ${version}`);
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => {
  await browser?.close();
  await stop();
});

const open = async (page: Page) => {
  await page.goto(at, { waitUntil: 'networkidle' });
  await page.getByLabel('Name').fill('Apollo');
};
type Journey = Pick<OldTabOptions<Page>, 'action' | 'ready'>;

/** The same journey, with the new build put in the old one's place for real. */
async function deploy({ action, ready }: Journey) {
  await serve('old');
  const page = await browser.newPage();
  await open(page);
  let loads = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest()) loads++;
  });
  await serve('new');
  await action(page as never);
  const came = await (ready(page) as ReturnType<Page['locator']>)
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  const text = await page.innerText('body');
  await page.close();
  return { loads, came, text };
}

test('a link: Next meets the new build and loads the whole page', async () => {
  const journey: Journey = {
    action: (page) => page.getByRole('link', { name: 'Reports' }).click(),
    ready: (page) => page.getByRole('heading', { name: 'Reports' }),
  };
  const real = await deploy(journey);
  expect(real).toMatchObject({ loads: 1, came: true });
  expect(real.text).toContain('build new');

  await serve('old');
  const report = await runOldTab(browser, {
    open,
    ...journey,
    keep: () => [],
    missing: ['404'],
  });
  expect(report.files, formatOldTab(report)).not.toEqual([]);
  expect(report.rows[0], formatOldTab(report)).toMatchObject({
    outcome: 'held',
    reloads: real.loads,
    again: false,
    missing: [],
  });
}, 90_000);

test('a dynamic panel: Next shows its error page', async () => {
  const journey: Journey = {
    action: (page) => page.getByRole('button', { name: 'Invite' }).click(),
    ready: (page) => page.getByRole('dialog', { name: 'Invite people' }),
  };
  const real = await deploy(journey);
  expect(real).toMatchObject({ loads: 0, came: false });

  await serve('old');
  const report = await runOldTab(browser, {
    open,
    ...journey,
    keep: (page) => page.getByLabel('Name'),
    missing: ['404'],
    screen: true,
  });
  const [row] = report.rows;
  expect(row, formatOldTab(report)).toMatchObject({
    outcome: 'broken',
    reloads: real.loads,
  });
  expect(row!.findings.map(({ kind }) => kind)).toEqual(['stuck', 'lost']);
  expect(row!.screen).toBe(real.text.replace(/\s+/g, ' ').trim());
}, 90_000);
