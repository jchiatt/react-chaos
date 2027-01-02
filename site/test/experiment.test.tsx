// The front page, pressed the way a visitor presses it: again and again, with
// the boundaries moved in between. What it says has to be what it shows.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { shouldFail } from 'react-chaos';
import { Experiment } from '../src/gibbon/Experiment';
import {
  BOUNDARIES,
  PROBABILITY,
  REGIONS,
  SITES,
  type Boundaries,
} from '../src/gibbon/parts';

beforeEach(() => {
  history.replaceState(null, '', '/');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

/** What a visitor sees: the sentence, the picture, and the crashed row of the table. */
function look() {
  const upIn = (root: ParentNode) =>
    REGIONS.filter((id) => root.querySelector(`[data-region="${id}"]`));
  const player = screen.getByRole('group', { name: /music player/ });
  const row = document.querySelector('.matrix tr.is-now');
  return {
    sentence: screen.getByRole('status').textContent,
    isBroken: screen.getByRole('status').className.includes('is-broken'),
    up: upIn(player),
    row: row && {
      name: row.querySelector('th button')!.textContent,
      marks: [...row.querySelectorAll('td .mark')].map((mark) =>
        mark.className.replace('mark mark-', ''),
      ),
    },
  };
}

/** What has to be left when `failed` crashes, worked out without any of the page's code. */
function expected(failed: string, boundaries: Boundaries) {
  const gone: string[] =
    boundaries === 'app'
      ? [...REGIONS]
      : failed === 'track' && boundaries === 'feature'
        ? ['track', 'play']
        : [failed];
  return {
    up: REGIONS.filter((id) => !gone.includes(id)),
    isBroken:
      boundaries === 'app' || (boundaries === 'part' && failed === 'track'),
  };
}

function check(failed: string, boundaries: Boundaries) {
  const seen = look();
  const { up, isBroken } = expected(failed, boundaries);
  const context = `${failed}, ${boundaries}: ${seen.sentence}`;
  expect(seen.up, context).toEqual(up);
  expect(seen.isBroken, context).toBe(isBroken);
  expect(seen.sentence!.toLowerCase(), context).toContain(
    `${failed}${failed === 'track' && !isBroken ? ' crashed and its play' : ' crashed'}`,
  );
  if (!isBroken) expect(seen.sentence, context).toContain('The rest still');
  if (boundaries === 'app') expect(seen.sentence).toContain('down too');
  expect(seen.row?.name, context).toBe(failed);
  expect(
    REGIONS.filter((_, i) => seen.row!.marks[i] === 'up'),
    context,
  ).toEqual(
    isBroken && boundaries === 'part' ? up.filter((id) => id !== 'play') : up,
  );
  expect(seen.row!.marks.includes('broken'), context).toBe(isBroken);
  return seen;
}

const seedNow = () => new URLSearchParams(location.search).get('chaos')!;
const failedNow = () =>
  SITES.filter((id) =>
    shouldFail({ seed: seedNow(), id, probability: PROBABILITY }),
  );

test('ten presses in a row, with the boundaries moved in between', async () => {
  const layouts = Object.keys(BOUNDARIES) as Boundaries[];
  render(<Experiment />);
  await settle();
  const seeds: string[] = [];
  for (let press = 0; press < 10; press++) {
    fireEvent.click(screen.getByRole('button', { name: /^Break (some|ano)/ }));
    await settle();
    seeds.push(seedNow());
    const failed = failedNow();
    expect(failed).toHaveLength(1);
    const boundaries = layouts[Math.floor(press / 2) % 3]!;
    const next = layouts[Math.floor((press + 1) / 2) % 3]!;
    const seen = check(failed[0]!, boundaries);

    // The link, opened fresh, says and shows the same.
    const address = location.pathname + location.search;
    cleanup();
    render(<Experiment />);
    await settle();
    expect(location.pathname + location.search).toBe(address);
    expect(look()).toEqual(seen);

    if (next !== boundaries) {
      fireEvent.click(screen.getByLabelText(BOUNDARIES[next]));
      await settle();
      check(failed[0]!, next);
    }
  }
  expect(new Set(seeds).size).toBe(10);
}, 20_000);

test('ten presses without a reload, then every part in turn', async () => {
  const layouts = Object.keys(BOUNDARIES) as Boundaries[];
  render(<Experiment />);
  await settle();
  for (let press = 0; press < 10; press++) {
    const boundaries = layouts[press % 3]!;
    fireEvent.click(screen.getByLabelText(BOUNDARIES[boundaries]));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /^Break (some|ano)/ }));
    await settle();
    check(failedNow()[0]!, boundaries);
  }
  // By hand, by row, all in one layout: the table has to come out as the sweep's does.
  fireEvent.click(screen.getByLabelText(BOUNDARIES.part));
  await settle();
  for (const site of [...SITES, ...SITES]) {
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`^Break .*${site}$`) }),
    );
    await settle();
    check(site, 'part');
  }
  const table = () => document.querySelector('.matrix')!.textContent;
  const byHand = table();
  fireEvent.click(
    screen.getByRole('button', { name: 'Break every part in turn' }),
  );
  await waitFor(
    () => screen.getByRole('button', { name: 'Break every part in turn' }),
    { timeout: 10_000 },
  );
  await settle();
  expect(table()).toBe(byHand);
  check('friends', 'part');
}, 20_000);

test('put it back, and break it again', async () => {
  render(<Experiment />);
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Break something' }));
  await settle();
  check('lyrics', 'feature');
  fireEvent.click(screen.getByRole('button', { name: 'Put it back' }));
  await settle();
  expect(look()).toMatchObject({
    up: [...REGIONS],
    isBroken: false,
    row: null,
  });
  expect(location.search).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Break something' }));
  await settle();
  check('lyrics', 'feature');
});
