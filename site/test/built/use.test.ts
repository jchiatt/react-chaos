// What people come to do.
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import videos from '../../src/data/videos.json';
import { open, site, start, stop } from './serve';

beforeAll(start);
afterAll(stop);

const phone = { viewport: { width: 360, height: 740 } };

test.each([
  { name: 'a desk', options: {} },
  { name: 'a phone', options: phone },
])(
  'break something from the keyboard, and send the link, on $name',
  async ({ options }) => {
    const { page, wrong, close } = await open('/', options);
    const button = page.getByRole('button', { name: 'Break something' });
    await page.locator('.x-press button:enabled').waitFor();
    await button.focus();
    await page.keyboard.press('Enter');
    const said = page.getByRole('status');
    await said.getByText('The lyrics crashed. The rest still works.').waitFor();
    await page.getByText('No lyrics right now.', { exact: true }).waitFor();
    expect(await page.getByText('Everything Is Fine').first().isVisible()).toBe(
      true,
    );
    const link = page.url();
    expect(link).toMatch(/\?chaos=\w+$/);

    // The same link in another browser.
    const other = await open(link.replace(site, ''), options);
    await other.page
      .getByText('No lyrics right now.', { exact: true })
      .waitFor();
    await other.page
      .getByRole('status')
      .getByText('The lyrics crashed. The rest still works.')
      .waitFor();
    expect(other.wrong).toEqual([]);
    await other.close();

    // The same crash with one boundary around everything.
    await page.getByLabel('One for everything').check();
    await said.getByText('down too').waitFor();
    await page.getByText('Something went wrong.').waitFor();
    expect(await page.getByText('Up next').count()).toBe(0);
    expect(wrong).toEqual([]);
    await close();
  },
);

test.each([
  { boundaries: 'One per feature', verdicts: Array(4).fill('contained') },
  {
    boundaries: 'One per part',
    verdicts: ['violated', 'contained', 'contained', 'contained'],
  },
])(
  'on a phone every row says its verdict: $boundaries',
  async ({ boundaries, verdicts }) => {
    const { page, close } = await open('/', phone);
    await page.locator('.x-press button:enabled').waitFor();
    await page.getByLabel(boundaries).check();
    await page
      .getByRole('button', { name: 'Break every part in turn' })
      .click();
    const rows = page.locator('.x-report tbody tr');
    const seen = async () =>
      (await rows.allInnerTexts()).map(
        (text) => /contained|violated/.exec(text)?.[0],
      );
    await expect.poll(seen, { timeout: 15_000 }).toEqual(verdicts);
    // All of it, without scrolling sideways.
    const right = await page
      .locator('.x-report')
      .evaluate((report) =>
        Math.max(
          ...[...report.querySelectorAll('th, td, span')].map(
            (part) => part.getBoundingClientRect().right,
          ),
        ),
      );
    expect(right).toBeLessThanOrEqual(360);
    await close();
  },
);

test('press Tab from the top and reach the button in seven', async () => {
  const { page, close } = await open('/');
  await page.locator('.x-press button:enabled').waitFor();
  const reached: string[] = [];
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press('Tab');
    reached.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement;
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        const shown = outlineStyle !== 'none' && outlineWidth !== '0px';
        return `${element.innerText.trim() || element.getAttribute('aria-label')}${shown ? '' : ' (no ring)'}`;
      }),
    );
  }
  expect(reached).toEqual([
    'Skip to content',
    'React Chaos',
    'Guides',
    'Releases',
    'GitHub',
    'Dark colours',
    'Break something',
  ]);
  await close();
});

test('the music plays on, or stops, as the boundary says', async () => {
  const { page, close } = await open('/');
  await page.evaluate(() => {
    const kept = AudioContext.prototype.close;
    AudioContext.prototype.close = function () {
      document.body.dataset.silent = 'yes';
      return kept.call(this);
    };
  });
  const silent = () => page.evaluate(() => document.body.dataset.silent);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Break something' }).click();
  await page.getByText('No lyrics right now.', { exact: true }).waitFor();
  expect(await silent()).toBeUndefined();
  await page.getByRole('button', { name: 'Put it back' }).click();
  await page.getByLabel('One for everything').check();
  await page.evaluate(() => delete document.body.dataset.silent);
  await page.getByRole('button', { name: 'Break something' }).click();
  await page.getByText('Something went wrong.').waitFor();
  expect(await silent()).toBe('yes');

  // One per part: the button outlives the track, and has nothing to play.
  await page.getByRole('button', { name: 'Put it back' }).click();
  await page.getByLabel('One per part').check();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await page.evaluate(() => delete document.body.dataset.silent);
  await page.getByRole('button', { name: 'Break the track' }).click();
  await page.getByText('with nothing to play').waitFor();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  expect(await silent()).toBe('yes');
  await close();
});

test('search finds a guide', async () => {
  const { page, wrong, close } = await open('/docs');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search').fill('half-alive');
  const hit = page.locator('dialog a[href*="/docs/blast-radius"]').first();
  await hit.waitFor();
  await hit.click();
  await page.waitForURL(/\/docs\/blast-radius/);
  expect(wrong).toEqual([]);
  await close();
});

describe('the examples', () => {
  test('the shop replays one crash from its link', async () => {
    const { page, wrong, close } = await open(
      '/examples/storefront?chaos-fault=card-input',
    );
    await page.getByText('The card field failed to load.').first().waitFor();
    expect(await page.getByRole('button', { name: /^Pay/ }).count()).toBe(1);
    expect(wrong).toEqual([]);
    await page.getByRole('link', { name: /Read the guide/ }).click();
    await page.waitForURL(/\/docs\/blast-radius$/);
    await close();
  });

  test('the design system opens one cell from its link', async () => {
    const { page, wrong, close } = await open(
      '/examples/design-system?gallery-seed=kiln-ui&gallery-case=toast&gallery-condition=long-text',
    );
    await page
      .getByText(/overlap/)
      .first()
      .waitFor();
    expect(wrong).toEqual([]);
    await page.getByRole('link', { name: /Read the guide/ }).click();
    await page.waitForURL(/\/docs\/disaster-gallery$/);
    await close();
  });

  test('a link from the report in the guide opens its cell, with the same finding', async () => {
    const said = readFileSync('src/output/gallery.txt', 'utf8');
    const [, detail] = /button × long-text: .*: (.+)/.exec(said)!;
    const [, link] = /replay (\S+=button\S+=long-text)/.exec(said)!;
    const { page, close } = await open(`/examples/design-system${link}`);
    await page.getByText(detail!).first().waitFor();
    await page.getByText('Button', { exact: true }).first().waitFor();
    // So does one from before the cases had ids, with the text of that time.
    await page.goto(page.url().replace('=button&', '=bn&'));
    await page
      .getByText(/^Unfortunately we could not process your payment/)
      .first()
      .waitFor();
    await close();
  });

  test.each([
    { name: 'a desk', options: {} },
    { name: 'a phone', options: phone },
  ])(
    'the page of 2.5 leads to a table whose findings can be read, on $name',
    async ({ options }) => {
      const { page, wrong, close } = await open('/releases/2.5', options);
      await page.getByRole('link', { name: 'Open a table' }).click();
      const line = page.locator('.rcg-focus').getByText(/^in it: .*email/);
      await line.waitFor({ timeout: 80_000 }); // the rows above it are checked first
      await line.scrollIntoViewIfNeeded();
      // Nothing is drawn over it.
      const covered = await line.evaluate((element) => {
        const { left, top, height } = element.getBoundingClientRect();
        const there = document.elementFromPoint(left + 5, top + height / 2);
        return !element.contains(there);
      });
      expect(covered).toBe(false);
      expect(wrong).toEqual([]);
      await close();
    },
  );

  test('the form is fuzzed in the page', async () => {
    const { page, wrong, close } = await open('/examples/signup', {
      viewport: { width: 1280, height: 900 },
    });
    await page.getByRole('button', { name: 'Fuzz this form' }).click();
    await page
      .getByText(/the number input rewrites/)
      .first()
      .waitFor({
        timeout: 60_000,
      });
    // Zod asks whether it may compile its schemas, is told no, and goes on.
    expect(wrong.filter((said) => !said.includes('unsafe-eval'))).toEqual([]);
    await page.getByRole('link', { name: /Read the guide/ }).click();
    await page.waitForURL(/\/docs\/form-fuzz$/);
    await close();
  });
});

test('the page of 2.6 leads to a deploy that a visitor can try, on a phone too', async () => {
  const { page, wrong, close } = await open('/releases/2.6', {
    viewport: { width: 390, height: 800 },
  });
  await page.getByRole('link', { name: 'The mended form' }).click();
  const guide = page.getByRole('link', { name: 'Read the guide: Old tabs' });
  await guide.waitFor();
  await page.getByLabel('Your name').fill('Ann Lee');
  await page.getByRole('button', { name: 'Deploy a new version' }).click();
  await page.getByRole('button', { name: 'Read the club rules' }).click();
  await page.getByText('The page has loaded again by itself.').waitFor();
  expect(await page.getByLabel('Your name').inputValue()).toBe('Ann Lee');
  await page.getByRole('button', { name: 'Read the club rules' }).click();
  await page.getByRole('dialog', { name: 'Club rules' }).waitFor();
  expect(wrong.filter((said) => !said.includes('unsafe-eval'))).toEqual([]);

  // The form with the bug is gone after the click, and the way to the guide is not.
  await page.goto(`${site}/examples/signup?rules=planted&deploy=try`);
  await page.getByRole('button', { name: 'Deploy a new version' }).click();
  await page.getByRole('button', { name: 'Read the club rules' }).click();
  await page.getByLabel('Your name').waitFor({ state: 'detached' });
  await guide.click();
  await page.waitForURL(/\/docs\/old-tab$/);
  await close();
});

test('the signup example keeps what a visitor typed', async () => {
  const { page, close } = await open('/examples/signup');
  const field = (label: string) => page.getByLabel(label);
  const mine = async () => [
    await field('Your name').inputValue(),
    await field('Tip for the studio fund').inputValue(),
  ];
  const tipIs = (state: 'Fixed' | 'Planted') =>
    page.getByRole('button', { name: state }).first().click();
  const back = page.getByRole('button', { name: 'Put my entries back' });
  const replay = async () => {
    await page.getByRole('button', { name: 'tip/locale-comma' }).focus();
    await page.keyboard.press('Enter');
    await back.waitFor();
    expect((await mine())[1]).toBe('15');
  };

  // Another version of the form, and one whose number field refuses the entry.
  await tipIs('Fixed');
  await field('Your name').fill('Ann Lee');
  await field('Tip for the studio fund').fill('1,5');
  await tipIs('Planted');
  expect(await mine()).toEqual(['Ann Lee', '']);
  await tipIs('Fixed');
  expect(await mine()).toEqual(['Ann Lee', '1,5']);
  await tipIs('Planted');

  // A whole run.
  await page.getByRole('button', { name: 'Fuzz this form' }).click();
  await page.getByText(/this run found exactly those/).waitFor({
    timeout: 60_000,
  });
  await field('Tip for the studio fund').fill('3');
  expect(await mine()).toEqual(['Ann Lee', '3']);

  // What is typed during a run would be gone in a moment, so it is not taken.
  await page.getByRole('button', { name: 'Fuzz this form' }).click();
  await field('Your name').press('x');
  await page.getByText(/this run found exactly those/).waitFor({
    timeout: 60_000,
  });
  expect(await mine()).toEqual(['Ann Lee', '3']);

  // One case, from the keyboard. A second replay loses nothing.
  await replay();
  const link = page.url().replace(site, '');
  expect(link).toMatch(/case=tip%2Flocale-comma$/);
  await replay();
  await back.click();
  expect(await mine()).toEqual(['Ann Lee', '3']);
  expect(await back.count()).toBe(0);

  // A replayed case can be read and changed, and then it is theirs too.
  await replay();
  await field('Your name').fill('Tomás');
  await replay();
  await back.click();
  expect(await mine()).toEqual(['Tomás', '15']);
  await back.click();
  expect(await mine()).toEqual(['Ann Lee', '3']);
  await back.click();
  expect(await mine()).toEqual(['Tomás', '15']);
  await back.click();

  // With the lab closed the form is a form.
  await replay();
  await page.getByRole('button', { name: 'Close the Fuzz Lab' }).click();
  await field('Your name').fill('June');
  await page.getByRole('button', { name: 'Fuzz Lab' }).click();
  await back.click();
  expect(await mine()).toEqual(['Ann Lee', '3']);

  // Switching a bug while a case is on show.
  await replay();
  await tipIs('Fixed');
  expect(await mine()).toEqual(['Ann Lee', '3']);
  await close();

  // With the entries back, the address is no longer the case's: a reload does
  // not type it, and Back leads to where the visitor came from.
  const visit = await open('/docs/form-fuzz');
  await visit.page.getByRole('link', { name: 'This signup form' }).click();
  const tip = visit.page.getByLabel('Tip for the studio fund');
  await tip.fill('3');
  await visit.page.getByRole('button', { name: 'Fuzz this form' }).click();
  await visit.page.getByText(/this run found exactly those/).waitFor({
    timeout: 60_000,
  });
  const theCase = visit.page.getByRole('button', { name: 'tip/locale-comma' });
  await theCase.click();
  await visit.page.getByRole('button', { name: 'Put my entries back' }).click();
  expect(await tip.inputValue()).toBe('3');
  expect(new URL(visit.page.url()).search).toBe('');
  await visit.page.reload();
  await visit.page.waitForTimeout(1500);
  expect(await tip.inputValue()).toBe('');
  await visit.page.goBack();
  await visit.page.waitForURL(/\/docs\/form-fuzz$/);
  await visit.close();

  // The address of that case, opened by somebody else.
  const other = await open(link);
  await other.page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('#tip')?.value === '15',
  );
  await other.close();
});

describe.each(videos)('the video of $release', ({ release, file, length }) => {
  const source = `/video/${file}`;
  const path = `/releases/${release.replace(/\.0$/, '')}`;
  const here = existsSync(`dist${source}`);

  test.runIf(here)('plays with its captions, and jumps', async () => {
    const part = await fetch(site + source, {
      headers: { range: 'bytes=0-99' },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-length')).toBe('100');
    const { page, wrong, close } = await open(path);
    const player = page.locator('video');
    expect(await player.getAttribute('preload')).toBe('none');
    expect(await player.getAttribute('autoplay')).toBeNull();
    expect(await player.locator('source').getAttribute('src')).toBe(source);
    const poster = await fetch(site + (await player.getAttribute('poster')));
    expect(poster.headers.get('content-type')).toBe('image/jpeg');
    await page.getByText(`${length}, with captions`).waitFor();

    // From the keyboard, to the last scene but one.
    await page.getByText('Read it instead').focus();
    await page.keyboard.press('Enter');
    const scene = page.locator('.tour li').nth(-2);
    const button = scene.getByRole('button', { name: /^Play from / });
    const [minutes, seconds] = (await button.innerText()).split(':');
    const at = Number(minutes) * 60 + Number(seconds);
    await button.focus();
    await page.keyboard.press('Enter');
    const state = await page.waitForFunction((at) => {
      const video = document.querySelector('video')!;
      const track = video.textTracks[0];
      const cue = [...(track?.activeCues ?? [])].find(
        ({ startTime }) => startTime >= at,
      );
      return (
        cue && {
          paused: video.paused,
          focused: document.activeElement === video,
          captions: track!.mode,
          said: (cue as VTTCue).text.replace(/\s+/g, ' '),
          width: video.videoWidth,
          length: `${Math.floor(video.duration / 60)}:${String(Math.floor(video.duration % 60)).padStart(2, '0')}`,
        }
      );
    }, at);
    const { said, ...rest } = (await state.jsonValue())!;
    expect(rest).toEqual({
      paused: false,
      focused: true,
      captions: 'showing',
      width: 1920,
      length,
    });
    expect(await scene.innerText()).toContain(said);
    expect(wrong).toEqual([]);
    await close();
  });

  test.skipIf(here)(
    'is not here: there is its text, and no broken player',
    async () => {
      const { page, wrong, close } = await open(path);
      expect(await page.locator('video').count()).toBe(0);
      await page.locator('.tour li').last().waitFor();
      expect(await page.locator('.tour button').count()).toBe(0);
      await page.goto(`${site}/releases`);
      await page
        .getByRole('link', {
          name: `Read about ${path.slice('/releases/'.length)}, with`,
        })
        .waitFor();
      expect(wrong).toEqual([]);
      await close();
    },
  );
});
