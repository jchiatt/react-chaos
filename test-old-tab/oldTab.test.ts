import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright';
import { build } from 'vite';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  test as base,
  vi,
} from 'vitest';
import {
  formatOldTab,
  runOldTab,
  type OldTabOptions,
  type OldTabReport,
} from '../src/old-tab';
import { serve } from './server';

const folder = mkdtempSync(join(tmpdir(), 'old-tab-'));
let site: Awaited<ReturnType<typeof serve>>;
let at: string;
const button = (loads: string) =>
  `<button onclick="${loads}.then(() => { document.body.append(Object.assign(document.createElement('h1'), { textContent: 'Here' })) })">Go</button>`;

const classic = `<button onclick="const s = document.createElement('script'); s.src = '/here.js'; s.onerror = () => location.reload(); document.body.append(s)">Go</button>`;

beforeAll(async () => {
  // As `vite build` does it, which Vitest would otherwise turn into a build for tests.
  vi.stubEnv('NODE_ENV', 'production');
  await build({
    root: fileURLToPath(new URL('./app', import.meta.url)),
    configFile: false,
    logLevel: 'error',
    build: { outDir: folder, emptyOutDir: true },
  });
  vi.unstubAllEnvs();
  const pages: Record<string, string> = {
    '/late.js': 'export {};',
    '/here.js':
      "document.body.append(Object.assign(document.createElement('h1'), { textContent: 'Here' }))",
    '/sw.js': 'self.addEventListener("fetch", () => {});',
    '/worker': `<script>navigator.serviceWorker.register('/sw.js')</script>${button("import('/late.js')")}`,
    '/many': `${Array.from({ length: 300 }, (_, i) => `<script type="module" src="/many/${i}.js"></script>`).join('')}${button("import('/many/299.js')")}`,
    '/prefetched': `<link rel="prefetch" href="/late.js">${button("import('/late.js')")}`,
    '/other-file': `${button("Promise.allSettled([import('/late.js'), window.old ? import('/many/1.js') : 0])")}`,
    // A classic script, as webpack loads them. The host may let it be read as one.
    '/classic': classic,
    '/strict': classic,
    '/between': `<button onclick="import('/late.js').then(() => { location.hash = 'here'; show() }, () => { location.hash = 'here'; location.reload() })">Go</button><script>
      const show = () => document.body.append(Object.assign(document.createElement('h1'), { textContent: 'Here' }));
      if (location.hash) { addEventListener('load', show); setTimeout(() => import('/late.js').catch(() => location.reload()), 1000) }
    </script>`,
    '/loop': `<button onclick="location.hash = 'here'; get()">Go</button><script>
      const show = () => document.body.append(Object.assign(document.createElement('h1'), { textContent: 'Here' }));
      const get = () => import('/late.js').then(show, () => location.reload());
      if (location.hash) get();
    </script>`,
    // An app that starts once all of the page is there, its picture too.
    '/picture': `<button onclick="location.hash = 'here'; get()">Go</button><img src="/picture.svg"><script>
      const show = () => document.body.append(Object.assign(document.createElement('h1'), { textContent: 'Here' }));
      const get = () => import('/late.js').then(show, () => location.reload());
      if (location.hash) addEventListener('load', get);
    </script>`,
    '/slow': button("import('/late.js')"),
    '/private': `<p>Balance: 1234</p><label>Mail <input></label><p id="said"></p><button onclick="import('/late.js').catch(() => {}); said.textContent = 'Sent to ' + document.querySelector('input').value">Go</button>`,
    // As Astro's <ClientRouter> does: the next page is fetched, and its files loaded.
    '/router': button(
      "fetch('/next').then((r) => r.text()).then((html) => import(/src=.(.*?.js)/.exec(html)[1]))",
    ),
    '/next': '<script type="module" src="/late.js"></script>',
    // As React Router's framework mode does: no page, but a list of files.
    '/listed': button(
      "fetch('/list.json').then((r) => r.json()).then((list) => import(list[0]))",
    ),
    '/list.json': '["/late.js"]',
    '/unnamed': button(
      "fetch('/words').then((r) => r.text()).then(() => import('/late.js'))",
    ),
    '/words': '<p>See translate.js, late.json and the-late.js</p>',
    '/download': `<a href="/file.zip" download>Zip</a>${button("import('/late.js')")}`,
  };
  site = await serve(folder, pages);
  at = `http://localhost:${site.port}`;
  // The same server by another name is another origin.
  pages['/cdn'] = button(`import('http://127.0.0.1:${site.port}/late.js')`);
}, 60_000);
afterAll(() => {
  site?.close();
  rmSync(folder, { recursive: true, force: true });
});

type Options = OldTabOptions<Page>;
/**
 * Only what never comes takes this long, and a run stops after five times this.
 * So it is far more than a slow machine needs: with 2500, CI was out of time.
 */
const timeout = 7500;
/** By when a run has to be over, closing its pages included. */
const over = (timeout: number) => 5 * timeout + 10_000;

const test = base.extend<{
  run: (
    browser: Browser,
    options: Options,
  ) => Promise<{ report: OldTabReport; text: string }>;
}>({
  // A test that fails prints its reports: they say why, such as no time left.
  run: async ({ onTestFailed, task }, use) => {
    const reports: string[] = [];
    onTestFailed(() => console.log([task.name, ...reports].join('\n\n')));
    await use(async (browser, options) => {
      const start = Date.now();
      const report = await runOldTab(browser, options);
      const text = formatOldTab(report);
      const most = 5 * (options.timeout ?? 5000);
      reports.push(`After ${Date.now() - start} of ${most} ms:\n${text}`);
      return { report, text };
    });
  },
});
const visit =
  (way: string, { draft = '', path = '/' } = {}): Options['open'] =>
  async (page) => {
    await page.addInitScript(
      ([way, draft]) => {
        localStorage.setItem('way', way!);
        localStorage.setItem('draft', draft!);
      },
      [way, draft],
    );
    await page.goto(at + path);
    await page.getByLabel('Name').fill('Apollo');
  };
/** The server takes its time for every page that is loaded after `open`. */
const slowReloads =
  (open: Options['open'], wait: () => number): Options['open'] =>
  async (page) => {
    await open(page);
    await page.route('**/*', async (route) => {
      if (route.request().isNavigationRequest())
        await new Promise((done) => setTimeout(done, wait()));
      await route.fallback();
    });
  };
const invite: Omit<Options, 'open'> = {
  action: (page) => page.getByRole('button', { name: 'Invite' }).click(),
  ready: (page) => page.getByRole('dialog', { name: 'Invite people' }),
  keep: (page) => page.getByLabel('Name'),
  screen: true,
  timeout,
};
const follow = (name: string, exact = true): Omit<Options, 'open'> => ({
  action: (page) => page.getByRole('link', { name }).click({ timeout }),
  ready: (page) => page.getByRole('heading', { name, exact }),
  keep: () => [],
  screen: true,
  timeout,
});
const go = (path: string): Options => ({
  open: (page) => page.goto(at + path, { waitUntil: 'networkidle' }),
  action: (page) => page.getByRole('button', { name: 'Go' }).click(),
  ready: (page) => page.getByRole('heading', { name: 'Here' }),
  keep: () => [],
  timeout,
});
const outcomes = (report: OldTabReport) =>
  report.rows.map(({ deploy, outcome, findings }) =>
    [deploy, outcome, ...findings.map(({ kind }) => kind)].join(' '),
  );

describe.each([
  ['chromium', chromium],
  ['firefox', firefox],
  ['webkit', webkit],
] as const)('%s', { concurrent: true }, (name, type) => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await type.launch();
  });
  afterAll(() => browser?.close());

  test('an app that reloads once and keeps the draft is OK', async ({
    run,
  }) => {
    const { report, text } = await run(browser, {
      open: visit('guard', { draft: 'yes' }),
      ...invite,
    });
    expect(text).toContain(
      '2 of 2 held, 0 broken, 0 unreached, no reload loop. OK',
    );
    expect(report.ok).toBe(true);
    expect(report.files).toHaveLength(3);
    expect(report.rows.map((row) => row.reloads)).toEqual([1, 1, 1]);
    expect(report.rows[0]).toMatchObject({ again: true, recovered: false });
    expect(text).toContain(
      'the page loaded again once, and the person had to do it a second time. What was typed is still there',
    );
  });

  test('a test that holds the date still gets its report', async ({ run }) => {
    vi.setSystemTime('2027-01-02');
    try {
      const { report } = await run(browser, {
        open: visit('guard', { draft: 'yes' }),
        ...invite,
      });
      expect(outcomes(report)).toEqual([
        '404 held',
        'page held',
        'old page held',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('a reload that loses the draft is broken', async ({ run }) => {
    const { report, text } = await run(browser, {
      open: visit('vite'),
      ...invite,
    });
    expect(outcomes(report)).toEqual([
      '404 broken lost',
      'page broken lost',
      'old page held',
    ]);
    expect(text).toContain("lost: getByLabel('Name') is empty now");
    // It may be somebody's, and a report ends up in the log of a build.
    expect(text).not.toContain('Apollo');
  });

  test('nobody handles it: the crash takes the page and what was typed', async ({
    run,
  }) => {
    const { report, text } = await run(browser, {
      open: visit('none', { path: '/plain' }),
      ...invite,
    });
    expect(outcomes(report)).toEqual([
      '404 broken stuck lost blank',
      'page broken stuck lost blank',
      'old page unreached',
    ]);
    expect(text).toContain("getByLabel('Name') is not on the page any more");
    expect(text).toContain('so there was no loop to look for');
  });

  test('a retry button alone does not help', async ({ run }) => {
    const { report, text } = await run(browser, {
      open: visit('boundary'),
      ...invite,
      recover: (page) =>
        page.getByRole('button', { name: 'Try again' }).click(),
    });
    expect(outcomes(report)).toEqual([
      '404 broken stuck',
      'page broken stuck',
      'old page unreached',
    ]);
    expect(report.rows[0]!.recovered).toBe(true);
    expect(text).toMatch(
      /new on the screen: ".*Something went wrong\. Try again"/,
    );
  });

  test('a button that reloads does, with `recover`', async ({ run }) => {
    const { report, text } = await run(browser, {
      open: visit('prompt', { draft: 'yes' }),
      ...invite,
      recover: (page) => page.getByRole('button', { name: 'Reload' }).click(),
    });
    expect(text).toContain('once, after `recover`, and the person');
    expect(report.ok).toBe(true);
  });

  // React Router's error screen has "…/Reports-abc.js" in a heading.
  test('`ready` on the crash screen is no proof', async ({ run }) => {
    const { report, text } = await run(browser, {
      open: visit('none'),
      ...follow('Reports', false),
    });
    expect(text).toContain('Unexpected Application Error!');
    expect(report.ok).toBe(false);
    expect(report.rows.map((row) => row.outcome)).not.toContain('held');
  });

  // WebKit kept the answer for the missing file and gave it to the new page.
  test('a fake answer does not outlive the reload', async ({ run }) => {
    const { report, text } = await run(browser, {
      open: visit('vite'),
      ...follow('Reports'),
    });
    expect(text).toContain('2 of 2 held');
    expect(report.ok).toBe(true);
    expect(text).toContain('Nothing was named in `keep`');
  });

  test('a reload that lands on the new page needs no second try', async ({
    run,
  }) => {
    const { report } = await run(browser, {
      open: visit('guard'),
      ...follow('Orders'),
    });
    expect(outcomes(report)).toEqual([
      '404 held',
      'page held',
      'old page held',
    ]);
    expect(report.rows[0]).toMatchObject({ again: false, reloads: 1 });
  });

  test('a reload without a guard loops when it gets the old page', async ({
    run,
  }) => {
    const { report, text } = await run(browser, {
      open: visit('vite'),
      ...follow('Orders'),
    });
    expect(outcomes(report)).toEqual([
      '404 held',
      'page held',
      'old page broken loop',
    ]);
    expect(text).toMatch(/loaded again \d+ times by itself, and did not stop/);
  });

  // Each reload takes more than a quarter of `timeout`.
  test('a loop is one on a slow server too', async ({ run }) => {
    const { report } = await run(browser, {
      open: slowReloads(visit('vite'), () => timeout / 4 + 200),
      ...follow('Orders'),
    });
    expect(outcomes(report)).toEqual([
      '404 held',
      'page held',
      'old page broken loop',
    ]);
  });

  test('a reload that takes longer than `timeout` has not stopped', async ({
    run,
  }) => {
    let visits = 0;
    const timeout = 4000;
    const { report } = await run(browser, {
      open: (page) => {
        // After the visit without a deploy and one with it: the old page.
        const wait = ++visits === 3 ? timeout + 2000 : 0;
        return slowReloads(visit('vite'), () => wait)(page);
      },
      ...follow('Orders'),
      missing: ['404'],
      timeout,
    });
    expect(outcomes(report)).toEqual(['404 held', 'old page unreached']);
    expect(report.rows[1]!.why).toContain('no time left');
  });

  test('a page whose start is there, and the rest not, has not stopped', async ({
    run,
  }) => {
    let visits = 0;
    const timeout = 4000;
    const { report } = await run(browser, {
      ...go('/loop'),
      open: async (page) => {
        await page.goto(`${at}/loop`);
        if (++visits === 3)
          await page.evaluate(
            (ms) => (document.cookie = `rest-after=${ms}`),
            timeout + 2000,
          );
      },
      missing: ['404'],
      timeout,
    });
    expect(outcomes(report)).toEqual(['404 held', 'old page unreached']);
    expect(report.rows[1]!.why).toContain('no time left');
  });

  test.for(['6 s', 'for ever'])(
    'a page that waits %s for a picture has not stopped',
    async (wait, { run }) => {
      let visits = 0;
      const { report } = await run(browser, {
        ...go('/picture'),
        open: async (page) => {
          const slow = ++visits === 3;
          let loads = 0;
          await page.route('**/picture.svg', async (route) => {
            if (slow && loads++)
              await new Promise((done) => {
                if (wait === '6 s') setTimeout(done, 6000);
              });
            await route.fulfill({
              contentType: 'image/svg+xml',
              body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
            });
          });
          await page.goto(`${at}/picture`);
        },
        missing: ['404'],
        timeout: 4000,
      });
      expect(outcomes(report)).toEqual(['404 held', 'old page unreached']);
      expect(report.rows[1]!.why).toContain(
        'no time left, and the page was still loading, so it may load again. It waited for: image.',
      );
    },
  );

  test('an app that stops is held on a slow server, with the default `timeout`', async ({
    run,
  }) => {
    const { report } = await run(browser, {
      open: slowReloads(visit('guard'), () => 1500),
      ...follow('Reports'),
      missing: ['404'],
      timeout: undefined,
    });
    expect(outcomes(report)).toEqual(['404 held', 'old page held']);
    expect(report.rows[1]!.reloads).toBe(1);
  });

  // It loads, shows what the person wanted, and only then misses its file.
  test('`ready` between two reloads does not end the loop', async ({ run }) => {
    const { report } = await run(browser, go('/between'));
    expect(outcomes(report)).toEqual([
      '404 held',
      'page held',
      'old page broken loop',
    ]);
  });

  // Playwright's WebKit does not act on a prefetch, so there the file is gone.
  test.skipIf(name === 'webkit')(
    'a prefetched file is not gone',
    async ({ run }) => {
      const { report, text } = await run(browser, go('/prefetched'));
      expect(report.rows).toEqual([]);
      expect(text).toContain('such as from a preload or a prefetch');
    },
  );

  // The browser lists the first 250 files only.
  test('a file is known as loaded in a page with 300 of them', async ({
    run,
  }) => {
    const { report } = await run(browser, go('/many'));
    expect(report.problems[0]).toMatch(/no script or stylesheet/);
  });

  test('files of another origin are named, not made to go missing', async ({
    run,
  }) => {
    const { report } = await run(browser, go('/cdn'));
    expect(report.elsewhere).toEqual([`http://127.0.0.1:${site.port}/late.js`]);
    expect(report.problems[0]).toMatch(
      /Nothing was tested\. Every file .* another origin .*late\.js/,
    );
  });

  test('a page fetched by script would name the new files, so nothing is proved', async ({
    run,
  }) => {
    const { report, text } = await run(browser, go('/router'));
    expect(outcomes(report)).toEqual([
      '404 unreached',
      'page unreached',
      'old page unreached',
    ]);
    expect(text).toContain(
      'fetched a page of HTML by script, and it names /late.js.',
    );
  });

  test.for(['/listed', '/unnamed'])(
    'what %s fetches does not excuse it',
    async (path, { run }) => {
      const { report } = await run(browser, go(path));
      expect(outcomes(report)).toEqual([
        '404 broken stuck',
        'page broken stuck',
        'old page unreached',
      ]);
    },
  );

  test('a service worker is refused', async ({ run }) => {
    const { report } = await run(browser, go('/worker'));
    expect(report.ok).toBe(false);
    expect(report.problems[0]).toContain("serviceWorkers: 'block'");
  });

  test('a page that loads by itself is not an old tab', async ({ run }) => {
    const { report } = await run(browser, {
      ...go('/many'),
      action: (page) => page.evaluate((to) => location.assign(to), `${at}/`),
      ready: (page) => page.getByRole('heading', { name: 'New project' }),
    });
    expect(report.problems[0]).toContain('loads a whole new page');
  });
});

describe('in one browser', { concurrent: true }, () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  });
  afterAll(() => browser?.close());

  test('only the answers it was given are tried', async ({ run }) => {
    const { report } = await run(browser, {
      open: visit('guard', { draft: 'yes' }),
      ...invite,
      missing: ['404'],
    });
    expect(outcomes(report)).toEqual(['404 held', 'old page held']);
    await expect(
      runOldTab(browser, { open: visit(''), ...invite, missing: [] }),
    ).rejects.toThrow('`missing` takes');
  });

  test('a field may take its time to answer', async ({ run }) => {
    let asked = 0;
    const { report } = await run(browser, {
      ...invite,
      open: async (page) => {
        await visit('guard', { draft: 'yes' })(page);
        asked = 0;
      },
      keep: (page) => {
        const field = page.getByLabel('Name');
        return {
          isVisible: () => field.isVisible(),
          evaluate: async (read) => {
            // The first time before the action, and the first time after it.
            if (++asked <= 2)
              await new Promise((done) => setTimeout(done, 2000));
            return field.evaluate(read);
          },
        };
      },
      missing: ['404'],
    });
    expect(report.problems).toEqual([]);
    expect(outcomes(report)).toEqual(['404 held', 'old page held']);
  });

  test('a visit that begins in another way than the first says so', async ({
    run,
  }) => {
    let visits = 0;
    const { report } = await run(browser, {
      ...invite,
      open: (page) =>
        visits++ ? page.goto(at) : visit('guard', { draft: 'yes' })(page),
      missing: ['404'],
    });
    expect(report.rows[0]!.why).toBe(
      'this visit did not begin as the first one did. A field in `keep` was empty or not on the page before the action, so there was nothing to lose. Fill it in `open`.',
    );
  });

  test('a download leaves the tab as old as it was', async ({ run }) => {
    const { report } = await run(browser, {
      ...go('/download'),
      open: async (page) => {
        await page.route('**/file.zip', (route) =>
          route.fulfill({
            headers: { 'content-disposition': 'attachment' },
            body: 'x',
          }),
        );
        await page.goto(`${at}/download`);
      },
      action: async (page) => {
        const saved = page.waitForEvent('download');
        await page.evaluate(() => location.assign('/file.zip'));
        await saved;
        await page.getByRole('button', { name: 'Go' }).click();
      },
    });
    expect(report.rows[0]).toMatchObject({ outcome: 'broken', reloads: 0 });
  });

  test('a missing file that the action does not need proves nothing', async ({
    run,
  }) => {
    const { report } = await run(browser, {
      ...go('/other-file'),
      open: async (page) => {
        await page.goto(`${at}/other-file`);
        // Only the later visits have the file, and ask for another one.
        if (visits++) await page.evaluate("window.old = import('/late.js')");
      },
    });
    expect(report.rows[0]!.outcome).toBe('unreached');
    expect(report.rows[0]!.why).toContain('/many/1.js');
  });
  let visits = 0;

  test('a test that is none says so', async ({ run }) => {
    const { report: there } = await run(browser, {
      open: visit('none'),
      ...invite,
      ready: (page) => page.getByRole('heading', { name: 'New project' }),
    });
    expect(there.problems[0]).toContain('before the action');
    const { report: empty } = await run(browser, {
      ...invite,
      open: (page) => page.goto(at),
    });
    expect(empty.problems[0]).toContain('nothing to lose');
    const { report: never } = await run(browser, {
      open: visit('none'),
      ...invite,
      ready: (page) => page.getByText('No such thing'),
      timeout: 2500,
    });
    expect(never.problems[0]).toContain('did not come within 2500 ms');
    const { report: left } = await run(browser, {
      open: visit('none'),
      ...follow('Reports'),
      keep: (page) => page.getByLabel('Name'),
    });
    expect(left.problems[0]).toContain('without any deploy');
    for (const report of [there, empty, never, left])
      expect(report).toMatchObject({ ok: false, rows: [] });
  });

  // `nosniff` keeps the browser from reading HTML as a script, so the app hears
  // of the error. Without it nothing is said, and the app waits for ever.
  test('the app’s page comes with the header its host sends', async ({
    run,
  }) => {
    const { report: loose } = await run(browser, go('/classic'));
    expect(outcomes(loose).slice(0, 2)).toEqual([
      '404 held',
      'page broken stuck',
    ]);
    expect(formatOldTab(loose)).toContain("leave it out: missing: ['404']");
    const { report: strict } = await run(browser, go('/strict'));
    expect(outcomes(strict).slice(0, 2)).toEqual(['404 held', 'page held']);
  });

  // A report ends up in the log of a build, and the page can be anybody's.
  test('a report has no text of the page unless it is asked for', async ({
    run,
  }) => {
    const options: Options = {
      ...go('/private'),
      open: async (page) => {
        await page.goto(`${at}/private`);
        await page.getByLabel('Mail').fill('ann@example.com');
      },
      keep: (page) => page.getByLabel('Mail'),
      timeout: 2500,
    };
    const { report, text } = await run(browser, options);
    expect(text).toContain('something new is on the screen');
    for (const all of [text, JSON.stringify(report)])
      expect(all).not.toMatch(/Sent to|Balance|ann@example|private/);
    // What was there before the action is no news.
    const asked = await run(browser, { ...options, screen: true });
    expect(asked.text).toContain(
      'new on the screen: "Sent to ann@example.com"',
    );
  });

  test('a page that is slow to open does not use up the time for the report', async ({
    run,
  }) => {
    let visits = 0;
    const options: Options = {
      ...go('/slow'),
      open: async (page) => {
        // The first visit is quick. After it the server hangs.
        if (visits++) await page.route('**/slow', () => new Promise(() => {}));
        await page.goto(`${at}/slow`);
      },
      timeout: 2000,
    };
    const start = Date.now();
    const { report } = await run(browser, options);
    expect(Date.now() - start).toBeLessThan(over(2000));
    expect(report.rows[0]).toMatchObject({ outcome: 'unreached' });
    expect(report.rows[0]!.why).toContain('no time left');
    const { report: never } = await run(browser, options);
    expect(never.problems[0]).toContain(
      '`open` did not finish within 10000 ms',
    );
  });

  // Node prints a warning for it, in the middle of somebody's test results.
  test('no timer is set to a time before now', async ({ run }) => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    let visits = 0;
    const { report } = await run(browser, {
      ...go('/slow'),
      open: async (page) => {
        if (visits++) await new Promise(() => {});
        await page.goto(`${at}/slow`);
      },
      timeout: 1500,
    });
    const times = timers.mock.calls.map(([, ms]) => ms ?? 0);
    timers.mockRestore();
    expect(report.rows[1]!.why).toContain('no time left');
    expect(times.filter((ms) => ms < 0)).toEqual([]);
  });

  test('a later visit that fails to open does not cost the report', async ({
    run,
  }) => {
    let visits = 0;
    const { report } = await run(browser, {
      ...go('/slow'),
      open: async (page) => {
        if (visits++ === 1) throw new Error('Timeout 1000ms exceeded.');
        await page.goto(`${at}/slow`);
      },
    });
    expect(report.rows[0]!.outcome).toBe('unreached');
    expect(report.rows[0]!.why).toBe(
      '`open` worked before, and failed this time: Timeout 1000ms exceeded.',
    );
    expect(report.rows[1]!.findings[0]!.kind).toBe('stuck');
    await expect(
      runOldTab(browser, {
        ...go('/slow'),
        open: () => Promise.reject(new Error('No such page')),
      }),
    ).rejects.toThrow('No such page');
  });

  test('an `open` without its promise is told so', async ({ run }) => {
    const forgot = (page: Page) => {
      page.goto(`${at}/slow`).catch(() => {});
    };
    const { report } = await run(browser, {
      ...go('/slow'),
      open: forgot as unknown as Options['open'],
    });
    expect(report.problems).toEqual([
      expect.stringContaining('Does it return its promise?'),
    ]);
    const thrown = () => {
      throw new Error('No such page');
    };
    await expect(
      runOldTab(browser, { ...go('/slow'), open: thrown }),
    ).rejects.toThrow('No such page');
  });

  test('a page that freezes as soon as it is open ends in time', async ({
    run,
  }) => {
    const start = Date.now();
    const { report } = await run(browser, {
      ...go('/slow'),
      open: async (page) => {
        await page.goto(`${at}/slow`);
        await page.evaluate('setTimeout(() => { for (;;); }, 0)');
      },
      timeout: 2500,
    });
    expect(Date.now() - start).toBeLessThan(over(2500));
    expect(report.problems[0]).toContain('did not come within 2500 ms');
  });

  test('what comes just before the time is up has come', async ({ run }) => {
    const { action, ready, ...rest } = go('/slow');
    const timeout = 4000;
    let acted = 0;
    const { report } = await run(browser, {
      ...rest,
      action: async (page) => {
        await action(page);
        acted = Date.now();
      },
      // By the clock, so that a slow page does not move the moment.
      ready: (page) => {
        const here = ready(page);
        return {
          isVisible: async () =>
            (await here.isVisible()) && Date.now() - acted > timeout - 350,
          evaluate: (read) => here.evaluate(read),
        };
      },
      missing: ['404'],
      timeout,
    });
    expect(report.problems).toEqual([]);
  });

  test('the report comes before Playwright gives up on the test', async ({
    run,
  }) => {
    const start = Date.now();
    const { report } = await run(browser, {
      open: visit('boundary'),
      ...invite,
      recover: async (page) => {
        await page.getByRole('button', { name: 'No such button' }).click();
      },
      timeout: undefined,
    });
    // 30 s is the default for a whole Playwright test.
    expect(Date.now() - start).toBeLessThan(27_000);
    expect(report.rows[0]!.findings[0]!.kind).toBe('stuck');
  });
});
