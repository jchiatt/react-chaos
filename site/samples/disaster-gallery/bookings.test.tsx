import { expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';
import { BookingsTable } from './BookingsTable';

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
