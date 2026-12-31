export interface Order {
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

export function OrdersTable({ rows }: { rows: Order[] }) {
  return (
    <table style={{ width: '100%' }}>
      <tbody>
        {rows.map(({ id, customer, createdAt, status }) => (
          <tr key={id}>
            <td>{customer ?? 'No name'}</td>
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
