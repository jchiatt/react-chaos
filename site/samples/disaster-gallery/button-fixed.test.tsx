import { expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';

// #region fixed
function Button({ label }: { label: string }) {
  return (
    <button
      style={{
        font: 'inherit',
        minWidth: 160,
        maxWidth: '100%',
        overflowWrap: 'anywhere',
      }}
    >
      {label}
    </button>
  );
}
// #endregion fixed

const cases = [
  defineCase(Button, { base: { label: 'Save' }, text: ['label'] }),
];

test('the button survives real content', async () => {
  const report = await runGallery(cases, { seed: 'my-library' });
  expect(report.ok, formatGallery(report)).toBe(true);
}, 120_000); // 2 minutes
