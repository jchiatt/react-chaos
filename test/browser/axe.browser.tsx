// What axe says about a cell of <Gallery>: the same as in runGallery, though
// each cell of the grid is itself a button.
import axe from 'axe-core';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import {
  defineCase,
  Gallery,
  runGallery,
  type AxeLike,
  type GalleryReport,
} from '../../src/gallery';

const conditions = ['base', 'huge-data'] as const;

/** Small links, far enough from each other for WCAG's target size. */
function Links({ items }: { items: { id: number; label: string }[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {items.map(({ id, label }) => (
        <li key={id} style={{ font: '14px/20px sans-serif', padding: 10 }}>
          <a href={`#${id}`} style={{ color: '#00c', display: 'block' }}>
            {label}
          </a>
        </li>
      ))}
    </ul>
  );
}
const links = defineCase(Links, {
  base: {
    items: [
      { id: 1, label: 'Mugs' },
      { id: 2, label: 'Plates' },
    ],
  },
  data: ['items'],
  id: 'links',
  width: 300,
});

let close: (() => void) | undefined;
afterEach(() => close?.());

function show(axe: AxeLike, onReport?: (report: GalleryReport) => void) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    root.unmount();
    host.remove();
  };
  root.render(
    <Gallery
      cases={[links]}
      conditions={conditions}
      axe={axe}
      onReport={onReport}
    />,
  );
  return host;
}

test('the cell around a link is not a target that it is too close to', async () => {
  /** What axe could not decide, such as with "too many rects". */
  const undecided: string[] = [];
  const watched: AxeLike = {
    async run(context, options) {
      const result = await axe.run(context, options);
      undecided.push(
        ...result.incomplete.flatMap(({ id, nodes }) => nodes.map(() => id)),
      );
      return result;
    },
  };
  const alone = await runGallery([links], { conditions, axe });
  const report = await new Promise((resolve) => show(watched, resolve));
  expect(alone.ok).toBe(true);
  expect(report).toEqual(alone);
  expect(undecided).toEqual([]);
});

test('only axe is not told that a cell is a button', async () => {
  const cells = () => [...document.querySelectorAll('.rcg-cell')];
  const told: unknown[] = [];
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) =>
    changes.push(...records.filter((r) => r.attributeName === 'role')),
  );
  observer.observe(document.body, { attributes: true, subtree: true });
  const failing: AxeLike = {
    async run() {
      told.push(cells().map((cell) => cell.getAttribute('role')));
      expect(document.querySelectorAll('.rcg-cell[role=button]')).toHaveLength(
        2,
      );
      expect(cells()[0]!.getAttribute('tabindex')).toBe('0');
      await new Promise((r) => setTimeout(r, 50));
      if (told.length > 1) throw new Error('axe fell over');
      return { violations: [] };
    },
  };
  const host = show(failing);
  await expect
    .poll(() => host.querySelector('.rcg-problem')?.textContent)
    .toContain('axe fell over');
  observer.disconnect();
  expect(told).toEqual(Array(2).fill([null, null]));
  expect(changes).toEqual([]);
  expect(cells().map((cell) => cell.getAttribute('role'))).toEqual([
    'button',
    'button',
  ]);
});
