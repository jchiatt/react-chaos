// Every page of the built site, as a visitor's browser gets it.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AxeResults } from 'axe-core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { open, site, start, stop } from './serve';

const paths = readdirSync('dist', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.html') && !file.startsWith('pagefind'))
  .map((file) => `/${file}`.replace(/(\/index)?\.html$/, '') || '/')
  .sort();
const own = paths.filter((path) => !path.startsWith('/examples'));
const axe = readFileSync(
  createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  'utf8',
);

beforeAll(start);
afterAll(stop);

test('nothing is missing', () => {
  expect(paths).toEqual([
    '/',
    '/404',
    '/docs',
    '/docs/api',
    '/docs/bad-responses',
    '/docs/blast-radius',
    '/docs/disaster-gallery',
    '/docs/error-boundaries',
    '/docs/form-fuzz',
    '/docs/migrating',
    '/docs/old-tab',
    '/docs/turning-chaos-on',
    '/examples/design-system',
    '/examples/signup',
    '/examples/storefront',
    '/releases',
    '/releases/2.1',
    '/releases/2.2',
    '/releases/2.3',
    '/releases/2.4',
    '/releases/2.5',
    '/releases/2.6',
    '/releases/2.7',
  ]);
});

describe.each(own)('%s', (path) => {
  test.each([
    { colorScheme: 'light', width: 1280 },
    { colorScheme: 'dark', width: 1280 },
    { colorScheme: 'light', width: 360 },
    { colorScheme: 'dark', width: 360 },
  ] as const)(
    '$colorScheme at $width px: axe, width, errors',
    async ({ colorScheme, width }) => {
      const { page, wrong, close } = await open(path, {
        colorScheme,
        viewport: { width, height: 800 },
        reducedMotion: 'reduce',
      });
      await page.waitForLoadState('networkidle');
      expect(wrong).toEqual([]);
      const spill = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(spill, 'pixels wider than the window').toBeLessThanOrEqual(0);
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() =>
        (
          window as unknown as {
            axe: { run(where: Document, how: object): Promise<AxeResults> };
          }
        ).axe.run(document, {
          runOnly: [
            'wcag2a',
            'wcag2aa',
            'wcag21a',
            'wcag21aa',
            'wcag22aa',
            'best-practice',
          ],
        }),
      );
      expect(
        violations.map(
          ({ id, nodes }) =>
            `${id}: ${nodes.map(({ target, failureSummary }) => `${target} ${failureSummary}`).join('\n')}`,
        ),
      ).toEqual([]);
      await close();
    },
  );

  test('says what it is, and leads nowhere dead', async () => {
    const { page, status, headers, close } = await open(path);
    expect(status).toBe(path === '/404' ? 200 : 200);
    expect(headers['content-security-policy']).toContain('frame-ancestors');
    expect(await page.locator('h1').count()).toBe(1);
    expect(await page.title()).toMatch(/React Chaos/);
    const description = await page
      .locator('meta[name=description]')
      .getAttribute('content');
    expect(description!.length).toBeGreaterThan(20);
    expect(await page.locator('link[rel=canonical]').getAttribute('href')).toBe(
      `https://reactchaos.dev${path === '/' ? '/' : path}`,
    );
    const links = await page
      .locator('a[href]')
      .evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
    const dead: string[] = [];
    for (const link of new Set(links)) {
      if (!link.startsWith(site)) continue;
      const { pathname, hash } = new URL(link);
      const answer = await fetch(site + pathname, { redirect: 'manual' });
      const text = await answer.text();
      if (answer.status !== 200) dead.push(`${answer.status} ${link}`);
      else if (
        hash &&
        !text.includes(`id="${decodeURIComponent(hash.slice(1))}"`)
      )
        dead.push(`no ${hash} in ${link}`);
    }
    expect(dead).toEqual([]);
    await close();
  });

  test('reads without JavaScript', async () => {
    const { page, close } = await open(path, { javaScriptEnabled: false });
    const words = await page.locator('main').innerText();
    expect(words.length).toBeGreaterThan(150);
    await close();
  });
});

test('titles and descriptions are each page’s own', async () => {
  const heads = await Promise.all(
    own.map(async (path) => {
      const html = await (await fetch(site + path)).text();
      return [
        /<title>(.*?)<\/title>/.exec(html)![1],
        /<meta name="description" content="(.*?)"/.exec(html)![1],
      ];
    }),
  );
  expect(new Set(heads.map(([title]) => title)).size).toBe(own.length);
  expect(new Set(heads.map(([, about]) => about)).size).toBe(own.length);
});

test('every heading of the releases has an address of its own, and an old one keeps it', async () => {
  const html = await (await fetch(`${site}/releases`)).text();
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id!);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  expect(html.indexOf('id="upgrading"')).toBeGreaterThan(
    html.indexOf('id="v2.1.0"'),
  );
});

test('a release promises a video only if its page has one', async () => {
  const { page, close } = await open('/releases');
  const promises = await page
    .locator('.release a[href^="/releases/"]')
    .filter({ hasText: 'every part explained' })
    .evaluateAll((all) =>
      all.map((a) => [a.getAttribute('href')!, a.textContent!] as const),
    );
  expect(promises.map(([path]) => path)).toEqual([
    '/releases/2.7',
    '/releases/2.6',
    '/releases/2.5',
    '/releases/2.4',
    '/releases/2.3',
    '/releases/2.2',
    '/releases/2.1',
  ]);
  for (const [path, words] of promises) {
    expect(words).toContain(path.replace('/releases/', ''));
    await page.goto(site + path);
    expect(await page.locator('video').count(), path).toBe(
      /video/.test(words) ? 1 : 0,
    );
  }
  await close();
});

test('the hint in the report of 2.4 is not cut off before it says what to add', async () => {
  const { page, close } = await open('/releases/2.4');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const [end, edge] = await page.locator('.output').evaluateAll((all) => {
      const says = "add keep: ['fieldName']";
      const walk = document.createTreeWalker(all[0]!, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walk.nextNode()) {
        const at = walk.currentNode.nodeValue!.indexOf(says);
        if (at < 0) continue;
        range.setStart(walk.currentNode, at);
        range.setEnd(walk.currentNode, at + says.length);
      }
      // The last 64 px of a report that goes on fade out.
      const box = all[0]!.getBoundingClientRect();
      return [range.getBoundingClientRect().right, box.right - 64] as const;
    });
    expect(end).toBeGreaterThan(0);
    expect(end, `at ${width} px`).toBeLessThanOrEqual(edge);
  }
  await close();
});

test('only the marked lines on the page of 2.5 are new, and a phone shows all of them', async () => {
  const before = readFileSync('src/output/2.4.0/bookings.txt', 'utf8');
  const { page, close } = await open('/releases/2.5', {
    viewport: { width: 360, height: 800 },
  });
  const outputs = await page.locator('.output').evaluateAll((all) =>
    all.map((output) => {
      const marked = output.querySelector('mark')?.textContent;
      const text = output.textContent!;
      return {
        marked,
        old: marked ? text.replace(`${marked}\n`, '') : text,
        spill: output.scrollWidth - output.clientWidth,
      };
    }),
  );
  expect(outputs.map(({ marked }) => marked?.trim())).toEqual([
    undefined,
    'in it: "Maximiliana Wolfeschlegelsteinhausenbergerdorff" (rows[].guest) and 2 more',
    expect.stringMatching(/^rows\[0\]: guest = "Rechts/),
    'in it: text from rows[].guest and 2 more',
  ]);
  for (const { old, spill } of outputs) {
    expect(before).toContain(old);
    expect(spill).toBe(0);
  }
  await close();
});

test('a phone shows every line on the page of 2.7 to its end', async () => {
  const { page, close } = await open('/releases/2.7');
  for (const width of [360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const boxes = await page
      .locator('.article :is(.astro-code, .output)')
      .evaluateAll((all) =>
        all.map((box) => ({
          text: box.textContent!,
          spill: box.scrollWidth - box.clientWidth,
        })),
      );
    expect(boxes.map(({ spill }) => spill)).toEqual([0, 0, 0, 0]);
    expect(boxes[2]!.text).toContain('You have no orders yet.');
  }
  await close();
});

test('a phone shows what people read to its end in the code of the guide', async () => {
  const { page, close } = await open('/docs/bad-responses', {
    viewport: { width: 360, height: 800 },
  });
  const spills = await page
    .locator('.expressive-code pre')
    .evaluateAll((all) =>
      all
        .filter((box) =>
          /no orders yet|could not load|not available/.test(box.textContent!),
        )
        .map((box) => box.scrollWidth - box.clientWidth),
    );
  expect(spills).toEqual([0, 0, 0, 0, 0]);
  await close();
});

test('an address that is not here', async () => {
  const { page, status, close } = await open('/no/such/page');
  expect(status).toBe(404);
  expect(await page.locator('h1').innerText()).toMatch(/nobody broke it/);
  await page.getByRole('link', { name: 'guides', exact: true }).last().click();
  await page.waitForURL(/\/docs$/);
  await close();
});

test('the feed and the map', async () => {
  const feed = await (await fetch(`${site}/releases/rss.xml`)).text();
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.1</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.2</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.3</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.4</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.5</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.6</link>');
  expect(feed).toContain('<link>https://reactchaos.dev/releases/2.7</link>');
  expect(feed).toContain('runRecovery');
  expect(feed).not.toMatch(/(&lt;|<)(script|link rel)/);
  const map = await (await fetch(`${site}/sitemap-0.xml`)).text();
  const listed = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) =>
    url!.replace('https://reactchaos.dev', '').replace(/^$/, '/'),
  );
  expect(listed.sort()).toEqual(paths.filter((path) => path !== '/404'));
});
