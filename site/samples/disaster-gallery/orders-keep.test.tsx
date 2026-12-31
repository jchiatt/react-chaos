import { expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';
import { OrdersTable } from './OrdersTable';

// #region keep
const orders = defineCase(OrdersTable, {
  base: {
    rows: [
      {
        id: 'ord_1042',
        customer: 'Ann Lee',
        createdAt: '2026-12-31T10:00:00Z',
        status: 'paid',
      },
    ],
  },
  data: ['rows'],
  keep: ['status'],
});
// #endregion keep

test('the orders table survives real content', async () => {
  const report = await runGallery([orders], { seed: 'my-shop' });
  expect(report.ok, formatGallery(report)).toBe(true);
}, 120_000); // 2 minutes
