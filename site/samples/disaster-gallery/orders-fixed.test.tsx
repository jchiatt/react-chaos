import { expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';

interface Order {
  id: string;
  customer: string | null;
  createdAt: string | null;
  status: 'paid' | 'refunded' | null;
}

const STATUS = {
  paid: { label: 'Paid', color: '#166534' },
  refunded: { label: 'Refunded', color: '#9a3412' },
};
const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

function OrdersTable({ rows }: { rows: Order[] }) {
  return (
    <table style={{ width: '100%' }}>
      <tbody>
        {rows.map(({ id, customer, createdAt, status }) => (
          <tr key={id}>
            {/* #region mend */}
            <td style={{ overflowWrap: 'anywhere' }}>
              {customer ?? 'No name'}
            </td>
            {/* #endregion mend */}
            <td>{createdAt && day.format(new Date(createdAt))}</td>
            <td>
              {status && (
                <b style={{ color: STATUS[status].color }}>
                  {STATUS[status].label}
                </b>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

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

test('the orders table survives real content', async () => {
  const report = await runGallery([orders], { seed: 'my-shop' });
  expect(report.ok, formatGallery(report)).toBe(true);
}, 120_000); // 2 minutes
