export interface Booking {
  id: string;
  guest: string | null;
  room: string | null;
  request: string | null;
}

/** AL for Ann Lee */
function initials(name: string) {
  const [first, last] = name.split(' ');
  return first[0] + last[0];
}

export function BookingsTable({ rows }: { rows: Booking[] }) {
  return (
    <table style={{ width: '100%' }}>
      <tbody>
        {rows.map(({ id, guest, room, request }) => (
          <tr key={id}>
            <td>{guest && <b>{initials(guest)}</b>}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{guest ?? 'No name'}</td>
            <td>{room}</td>
            <td>{request}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
