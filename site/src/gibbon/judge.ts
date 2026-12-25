import { REGIONS, REQUIRES, type Region } from './parts';

/** What a cell of the report says about one region under one fault. */
export type Verdict = 'up' | 'down' | 'broken';

/**
 * Judges what is left on the page after `failed` crashed, by the rules of the
 * blast radius. A part may go down when it crashed itself or needs one that
 * is down, and must go down when it needs one that is.
 */
export function judge(
  failed: readonly string[],
  isUp: (region: Region) => boolean,
): Record<Region, Verdict> {
  const verdict = (region: Region): Verdict => {
    const needs = REQUIRES[region];
    const adrift = needs !== undefined && !isUp(needs);
    if (isUp(region)) return adrift ? 'broken' : 'up';
    return failed.includes(region) || adrift ? 'down' : 'broken';
  };
  return Object.fromEntries(
    REGIONS.map((region) => [region, verdict(region)]),
  ) as Record<Region, Verdict>;
}
