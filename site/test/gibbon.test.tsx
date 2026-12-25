// The front page judges what is left on it by hand. It has to come to the
// answer of a real blast radius, wherever the error boundaries are.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ChaosProvider } from 'react-chaos';
import { runBlastRadius } from 'react-chaos/experiment';
import { Gibbon } from '../src/gibbon/Gibbon';
import { judge } from '../src/gibbon/judge';
import {
  BOUNDARIES,
  REGIONS,
  SITES,
  type Boundaries,
} from '../src/gibbon/parts';

afterEach(cleanup);

const sweep = (boundaries: Boundaries) =>
  runBlastRadius(<Gibbon boundaries={boundaries} />, {
    mount: (element) => render(element),
  });

test.each(Object.keys(BOUNDARIES) as Boundaries[])(
  'boundaries: %s',
  async (boundaries) => {
    const report = await sweep(boundaries);
    expect(report.problems).toEqual([]);
    expect(report.sites).toEqual([...SITES]);
    for (const row of report.rows) {
      const view = render(
        <ChaosProvider enabled faults={[row.fault]}>
          <Gibbon boundaries={boundaries} />
        </ChaosProvider>,
      );
      const byHand = judge(
        [row.fault],
        (region) => !!view.container.querySelector(`[data-region="${region}"]`),
      );
      const broken = new Set(row.violations.map((v) => v.region));
      const swept = Object.fromEntries(
        REGIONS.map((id) => [id, broken.has(id) ? 'broken' : row.regions[id]]),
      );
      expect(byHand, row.fault).toEqual(swept);
      view.unmount();
    }
  },
);

test('a boundary for each feature is the answer', async () => {
  expect((await sweep('feature')).ok).toBe(true);
  expect((await sweep('part')).violations).toMatchObject([
    { fault: 'track', region: 'play', kind: 'half-alive' },
  ]);
  expect((await sweep('app')).summary.contained).toBe(0);
});
