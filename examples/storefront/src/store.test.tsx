// Chaos in CI: the same blast-radius sweep the Chaos Lab runs in the browser,
// headless in jsdom. The fixed layout must contain every fault; the buggy one
// must show exactly its two planted bugs, so a new containment bug fails here
// in either layout.
import { describe, expect, test } from 'vitest';
import { formatBlastRadius } from 'react-chaos/experiment';
import { plantedBugs, sweepStore } from './sweep';

const SITES = [
  'avatar',
  'product',
  'reviews',
  'cart-items',
  'card-input',
  'recommendations',
];

describe('blast radius of the storefront', () => {
  test('fixed boundaries contain every fault', async () => {
    const report = await sweepStore('fixed', document.body, {
      // Also guards against a site that quietly stops rendering.
      faults: SITES,
    });
    console.info(formatBlastRadius(report));
    expect(report.sites).toEqual(SITES);
    expect(report.ok, formatBlastRadius(report)).toBe(true);
  });

  test('buggy boundaries break exactly the planted hypotheses', async () => {
    const report = await sweepStore('buggy', document.body, { faults: SITES });
    console.info(formatBlastRadius(report));
    expect(report.summary.unreached).toBe(0);
    expect(report.summary.escaped).toBe(0);
    expect(report.problems).toEqual([]);
    const found = report.violations.map(({ fault, region, kind }) => ({
      fault,
      region,
      kind,
    }));
    const planted = plantedBugs.flatMap((bug) => bug.violations);
    expect([...found].sort(byKey), formatBlastRadius(report)).toEqual(
      [...planted].sort(byKey),
    );
  });
});

function byKey(
  a: { fault: string; region: string },
  b: { fault: string; region: string },
) {
  return `${a.fault}>${a.region}`.localeCompare(`${b.fault}>${b.region}`);
}
