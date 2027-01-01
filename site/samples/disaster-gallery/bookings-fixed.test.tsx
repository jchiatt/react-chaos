import { expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';
import type { Booking } from './BookingsTable';

// #region initials
const characters = new Intl.Segmenter();

/** AL for Ann Lee, S for Sari, and a whole emoji if a word starts with one */
function initials(name: string) {
  const first = (word: string) => [...characters.segment(word)][0]?.segment;
  return name.split(' ').map(first).join('');
}
// #endregion initials

function BookingsTable({ rows }: { rows: Booking[] }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%' }}>
        <tbody>
          {rows.map(({ id, guest, room, request }) => (
            <tr key={id}>
              <td>{guest && <b>{initials(guest)}</b>}</td>
              {/* #region guest */}
              <td style={{ minWidth: '6em', overflowWrap: 'anywhere' }}>
                {guest ?? 'No name'}
              </td>
              {/* #endregion guest */}
              <td>{room}</td>
              <td>{request}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const bookings = defineCase(BookingsTable, {
  base: {
    rows: [
      {
        id: 'bkg_2041',
        guest: 'Ann Lee',
        room: 'Garden',
        request: 'Late arrival',
      },
    ],
  },
  data: ['rows'],
});

test('the bookings table survives real content', async () => {
  const report = await runGallery([bookings], { seed: 'motel' });
  expect(report.ok, formatGallery(report)).toBe(true);
}, 120_000); // 2 minutes
