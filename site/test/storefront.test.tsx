// The storefront's report, as the guide shows it.
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { formatBlastRadius } from 'react-chaos/experiment';
import { sweepStore } from '../../examples/storefront/src/sweep';
import { shown } from './shown';

test('the storefront with its two mistakes', async () => {
  const report = await sweepStore('buggy', document.body);
  expect(report.problems).toEqual([]);
  await shown('storefront.txt', formatBlastRadius(report), {
    readFile: (path) => readFile(path, 'utf8'),
    writeFile,
  });
});
