import { describe, expect, test } from 'vitest';
import { shouldFail } from '../src';

const ids = Array.from({ length: 20_000 }, (_, i) => `component-${i}`);

describe('shouldFail', () => {
  test('gives the same answer for the same seed and id', () => {
    for (const id of ids.slice(0, 200)) {
      const first = shouldFail({ seed: 'replay', id, probability: 0.5 });
      for (let i = 0; i < 5; i++) {
        expect(shouldFail({ seed: 'replay', id, probability: 0.5 })).toBe(
          first,
        );
      }
    }
  });

  test('never fails at 0 and always fails at 1', () => {
    for (const id of ids.slice(0, 200)) {
      expect(shouldFail({ seed: 's', id, probability: 0 })).toBe(false);
      expect(shouldFail({ seed: 's', id, probability: 1 })).toBe(true);
    }
  });

  test.each([2, 1.0001, -1, -0.0001, NaN, Infinity])(
    'throws a RangeError for probability %s',
    (probability) => {
      expect(() => shouldFail({ seed: 's', id: 'x', probability })).toThrow(
        RangeError,
      );
    },
  );

  // From plain JavaScript a probability may be any type. 2.0.0 took what
  // compares as 0 to 1 and refused the rest, so every 2.x release must too.
  const fromJs = (probability: unknown, id = 'x') =>
    shouldFail({ seed: 's', id, probability: probability as number });

  test('decides a numeric string as its number, as 2.0.0 did', () => {
    for (const p of [0, 0.1, 0.5, 0.9, 1])
      for (const id of ids.slice(0, 200))
        expect(fromJs(String(p), id)).toBe(fromJs(p, id));
  });

  test.each([
    [true, true],
    [false, false],
    [null, false],
    ['', false],
  ])('probability %j always decides %s, as in 2.0.0', (probability, fails) => {
    for (const id of ids.slice(0, 200))
      expect(fromJs(probability, id)).toBe(fails);
  });

  test.each(['abc', '1.5', '-0.1', '50%', undefined, {}])(
    'throws a RangeError for %j, as 2.0.0 did',
    (probability) => {
      expect(() => fromJs(probability)).toThrow(RangeError);
    },
  );

  test.each([0.1, 0.3, 0.5, 0.9])(
    'fails about %s of ids across many ids',
    (probability) => {
      const failed = ids.filter((id) =>
        shouldFail({ seed: 'distribution', id, probability }),
      ).length;
      expect(failed / ids.length).toBeCloseTo(probability, 1);
      expect(Math.abs(failed / ids.length - probability)).toBeLessThan(0.015);
    },
  );

  test('a new seed rerolls the decisions', () => {
    const changed = ids.filter(
      (id) =>
        shouldFail({ seed: 'a', id, probability: 0.5 }) !==
        shouldFail({ seed: 'b', id, probability: 0.5 }),
    ).length;
    // Two independent coins at p = 0.5 disagree half the time.
    expect(Math.abs(changed / ids.length - 0.5)).toBeLessThan(0.015);
  });

  test('a failure at one probability still fails at any higher one', () => {
    for (const id of ids.slice(0, 2000)) {
      if (shouldFail({ seed: 's', id, probability: 0.2 })) {
        expect(shouldFail({ seed: 's', id, probability: 0.6 })).toBe(true);
      }
    }
  });
});
