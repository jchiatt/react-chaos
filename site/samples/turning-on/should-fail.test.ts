import { expect, test } from 'vitest';

// #region should-fail
import { shouldFail } from 'react-chaos';

const cartFails = shouldFail({ seed: 'qa-1', id: 'cart', probability: 0.3 });
// #endregion should-fail

test('the same answer every time', () => {
  for (let i = 0; i < 100; i++)
    expect(shouldFail({ seed: 'qa-1', id: 'cart', probability: 0.3 })).toBe(
      cartFails,
    );
});
