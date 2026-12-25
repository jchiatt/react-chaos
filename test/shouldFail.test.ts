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

  test.each([
    ['a numeric string', '1'],
    ['a boolean', true],
    ['null', null],
  ])('throws a RangeError for %s probability', (_label, probability) => {
    expect(() =>
      shouldFail({
        seed: 's',
        id: 'x',
        probability: probability as unknown as number,
      }),
    ).toThrow(RangeError);
  });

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
