import { expect, test } from 'vitest';
import { EXPECTED, printed } from '../words.page';

test('formatWords prints the same in a real browser as in jsdom', async () => {
  expect(await printed()).toBe(EXPECTED);
});
