// What a finding says of the text in the rows, and that it can be read in <Gallery>.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import {
  defineCase,
  formatGallery,
  Gallery,
  runGallery,
  type ConditionId,
  type GalleryCase,
  type GalleryReport,
} from '../../src/gallery';

const font = { font: '14px/1.4 sans-serif' };
const HASH = 'a3f9c2e1b7d4058f6e2a9c1b3d5f7e9a0c2e4f6a8b1d3f5e7a9c0b2d4f6…';

interface Order {
  id: number;
  customer: string | null;
  status: 'paid' | null;
}
const LABEL = { paid: { text: 'Paid' } };
/** A long customer pushes it out of its container. An unknown status crashes it. */
function Orders({ rows }: { rows: Order[] }) {
  return (
    <table style={{ ...font, width: '100%' }}>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{row.customer ?? '—'}</td>
            <td>{row.status && LABEL[row.status].text}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
const orders = (keep: 'status'[] = ['status'], count = 1) =>
  defineCase(Orders, {
    base: {
      rows: Array.from({ length: count }, (_, id) => ({
        id,
        customer: 'Ann Lee',
        status: 'paid' as const,
      })),
    },
    data: ['rows'],
    keep,
  });

/** `rows` of each finding that is new to its column, by condition and kind. */
async function said(
  conditions: ConditionId[],
  ...cases: GalleryCase[]
): Promise<Record<string, string | undefined>> {
  const report = await runGallery(cases, { conditions, seed: 'my-shop' });
  const printed = formatGallery(report).split('\n');
  for (const f of report.findings) {
    const at = printed.indexOf(
      `✗ ${f.case} × ${f.condition}: ${f.kind} ${f.selector}: ${f.detail}`,
    );
    expect(at).toBeGreaterThan(0);
    if (f.rows) expect(printed[at + 1]).toBe(`    ${f.rows}`);
    else expect(printed[at + 1]).not.toMatch(/^ {4}(in it|\w+\[)/);
  }
  return Object.fromEntries(
    report.findings.map((f) => [`${f.condition} ${f.kind}`, f.rows]),
  );
}

describe('the text from the rows', () => {
  test('that is in a table that sticks out', async () => {
    expect(await said(['unbreakable'], orders())).toEqual({
      'unbreakable escapes-container': `in it: "${HASH}" (rows[].customer)`,
    });
  });

  test('that is cut off, and not the one beside it that fits', async () => {
    const Card = ({ rows }: { rows: { title: string; tag: string }[] }) => (
      <>
        {rows.map(({ title, tag }) => (
          <div key={title} style={{ ...font, width: 300, overflow: 'hidden' }}>
            <p style={{ overflowWrap: 'anywhere' }}>{title}</p>
            <p style={{ whiteSpace: 'nowrap', width: 60 }}>Tag: {tag}</p>
          </div>
        ))}
      </>
    );
    const rows = [{ title: 'Mug', tag: 'New' }];
    const all = await said(
      ['base', 'long-text', 'unbreakable'],
      defineCase(Card, { base: { rows }, data: ['rows'], width: 400 }),
    );
    expect(Object.keys(all)).toContain('unbreakable clipped');
    for (const line of Object.values(all))
      expect(line).toMatch(/^in it: ".+" \(rows\[\]\.tag\)$/);
  });

  test('that spills out of its box, as part of a longer text', async () => {
    const Names = ({ names }: { names: string[] }) => (
      <p style={font}>
        <span style={{ display: 'block', background: '#eee', width: 100, whiteSpace: 'nowrap' }}>
          {`Hi ${names[0]}!`}
        </span>
      </p>
    ); // prettier-ignore
    const all = await said(
      ['long-text'],
      defineCase(Names, { base: { names: ['Ann'] }, data: ['names'] }),
    );
    expect(all['long-text overflow']).toMatch(/^in it: ".+" \(names\[\]\)$/);
  });

  test('of the case itself, where the width or the font is what changed', async () => {
    const Tab = ({ tabs }: { tabs: { label: string }[] }) => (
      <div style={{ width: '40%', overflow: 'hidden', whiteSpace: 'nowrap' }}>
        <span style={{ ...font, fontSize: '1em' }}>{tabs[0]!.label}</span>
      </div>
    );
    const tab = defineCase(Tab, {
      base: { tabs: [{ label: 'Settings' }] },
      data: ['tabs'],
      width: 180,
    });
    expect(await said(['narrow'], tab)).toEqual({
      'narrow clipped': 'in it: text from tabs[].label',
    });
  });

  test('a crash: the text in its message, or else what the first row got', async () => {
    const Price = ({ rows }: { rows: { name: string; currency: string }[] }) => (
      <p style={font}>
        {rows.map(({ name, currency }) => name + new Intl.NumberFormat('en', { style: 'currency', currency }).format(3))}
      </p>
    ); // prettier-ignore
    const price = defineCase(Price, {
      base: { rows: [{ name: 'Mug', currency: 'EUR' }] },
      data: ['rows'],
    });
    expect(await said(['pseudo'], price)).toEqual({
      'pseudo crash': 'in it: text from rows[].currency',
    });
    expect((await said(['rtl'], price))['rtl crash']).toMatch(
      /^in it: "[^"]+" \(rows\[\]\.currency( or rows\[\]\.name)?\)$|^in it: "[^"]+" \(rows\[\]\.name or rows\[\]\.currency\)$/,
    );
    expect(
      (await said(['unbreakable'], orders([], 3)))['unbreakable crash'],
    ).toMatch(/^rows\[0\]: customer = ".{28}", status = ".{28}"$/);
    expect(await said(['pseudo'], orders([], 3))).toEqual({
      'pseudo crash': 'rows[0]: customer, status = new text',
    });
  });

  test('a crash on null: each field, where it is null for the first time', async () => {
    const Upper = ({ rows }: { rows: { id: number; title: string; tag: string }[] }) => (
      <p>{rows.map(({ title, tag }) => title.toUpperCase() + tag.trim())}</p>
    ); // prettier-ignore
    const upper = (count: number) => {
      const row = { title: 'Mug', tag: 'New' };
      const rows = Array.from({ length: count }, (_, id) => ({ id, ...row }));
      return defineCase(Upper, { base: { rows }, data: ['rows'] });
    };
    expect(await said(['null-data'], upper(1))).toEqual({
      'null-data crash': 'rows[0]: title, tag = null',
    });
    expect(await said(['null-data'], upper(4))).toEqual({
      'null-data crash': 'rows[0]: tag = null; rows[1]: title = null',
    });
  });

  test('an address in a row that was replaced', async () => {
    const Photo = ({ rows }: { rows: { avatar: string }[] }) => (
      <img src={rows[0]!.avatar} alt="" width={20} height={20} />
    );
    const avatar = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'; // prettier-ignore
    const all = await said(
      ['unbreakable'],
      defineCase(Photo, { base: { rows: [{ avatar }] }, data: ['rows'] }),
    );
    expect(all['unbreakable broken-image']).toMatch(/\(rows\[\]\.avatar\)$/);
  });

  test('nothing, where 500 rows are the reason or no row is concerned', async () => {
    const Page = ({ title, rows }: { title: string; rows: string[] }) => (
      <div style={font}>
        <h2 style={{ whiteSpace: 'nowrap', overflow: 'hidden', width: 60 }}>
          {title}
        </h2>
        <p style={{ overflowWrap: 'anywhere', maxHeight: 200, overflow: 'hidden' }}>
          {rows.join(', ')}
        </p>
      </div>
    ); // prettier-ignore
    const base = { title: 'Mugs', rows: ['Ann'] };
    const all = await said(
      ['long-text', 'huge-data'],
      defineCase(Page, { base, text: ['title'], data: ['rows'] }),
    );
    expect(all).toEqual({
      'long-text clipped': undefined,
      'huge-data clipped': undefined,
    });
  });
});

describe('an open cell that sticks out', () => {
  let close = () => {};
  afterEach(async () => {
    close();
    await page.viewport(1280, 900);
  });

  /** Runs a gallery, opens the cell under `unbreakable`, and holds its verdict against the grid's. */
  async function open(caseDef: GalleryCase, width: number) {
    await page.viewport(width, 900);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    close = () => {
      root.unmount();
      host.remove();
    };
    const report = await new Promise<GalleryReport>((onReport) =>
      root.render(
        <Gallery
          cases={[caseDef]}
          conditions={['unbreakable']}
          seed="my-shop"
          quietMs={5}
          replayLinks={false}
          onReport={onReport}
        />,
      ),
    );
    host.querySelectorAll<HTMLElement>('.rcg-cell')[1]!.click();
    const same = async () => {
      await expect.poll(() => host.querySelector('.rcg-replay')).toBeTruthy();
      expect(
        [...host.querySelectorAll('.rcg-focus .rcg-focus-findings li')].map(
          (li) => li.textContent,
        ),
      ).toEqual(
        report.findings.map(
          (f) => `escapes${f.selector} ${f.detail}${f.rows ?? ''}`,
        ),
      );
    };
    await same();
    // Replayed from here, with the room for it already made.
    const old = host.querySelector('.rcg-focus [data-chaos-cell]');
    host.querySelector<HTMLElement>('.rcg-focus .rcg-button')!.click();
    await expect
      .poll(() => host.querySelector('.rcg-focus [data-chaos-cell]'))
      .not.toBe(old);
    await same();
    const box = (selector: string) =>
      host.querySelector(selector)!.getBoundingClientRect();
    return { host, box };
  }

  const Centred = ({ label }: { label: string }) => (
    <div style={{ ...font, position: 'relative', display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap' }}>
      <i style={{ position: 'absolute', left: -9999 }}>for screen readers</i>
      <i className="tip" style={{ position: 'absolute', bottom: '100%', marginBottom: 40 }}>
        A tip
      </i>
      <b>{label}</b>
    </div>
  ); // prettier-ignore
  const centred = defineCase(Centred, {
    base: { label: 'Save' },
    text: ['label'],
  });

  /** Sticks out further than a phone is wide. */
  const Long = ({ rows }: { rows: string[] }) => (
    <table style={{ ...font, whiteSpace: 'nowrap' }}>
      <tbody>
        <tr>
          {rows.map((text, i) => (
            <td key={i}>{text}</td>
          ))}
        </tr>
      </tbody>
    </table>
  );
  const long = defineCase(Long, {
    base: { rows: ['a', 'b', 'c', 'd'] },
    data: ['rows'],
  });

  test('what opens above a cell that scrolls is not cut off', async () => {
    const above = { position: 'absolute', bottom: '100%', left: 0, height: 150 } as const; // prettier-ignore
    const Help = ({ rows }: { rows: string[] }) => {
      const [on, setOn] = useState(false);
      return (
        <div style={{ position: 'relative' }}>
          <style>{`.css-tip { display: none } button:focus + .css-tip { display: block }`}</style>
          <Long rows={rows} />
          <button onClick={() => setOn(!on)}>Help</button>
          <i className="css-tip" style={{ ...above, height: 250 }}>
            From CSS
          </i>
          {on && (
            <i className="tip" style={above}>
              From React
            </i>
          )}
        </div>
      );
    };
    const help = defineCase(Help, {
      base: { rows: ['a', 'b', 'c', 'd'] },
      data: ['rows'],
    });
    const { host, box } = await open(help, 390);
    const stage = '.rcg-focus-stage-wrap';
    await expect
      .poll(() => getComputedStyle(host.querySelector(stage)!).overflow)
      .toBe('auto');
    const button = host.querySelector<HTMLElement>(
      '.rcg-focus .rcg-host button',
    )!;
    const at = button.getBoundingClientRect();
    const close = host.querySelector('[aria-label="Close"]')!;
    const pressable = () => {
      const { left, top, width, height } = close.getBoundingClientRect();
      return document.elementFromPoint(left + width / 2, top + height / 2);
    };
    const usual = box(stage);
    button.click();
    await expect
      .poll(() => box('.rcg-focus .tip').top - box(stage).top)
      .toBeGreaterThanOrEqual(0);
    button.focus();
    await expect
      .poll(() => box('.rcg-focus .css-tip').top - box(stage).top)
      .toBeGreaterThanOrEqual(0);
    expect(box('.rcg-focus .css-tip').height).toBe(250);
    // Nothing has moved, and what is above the cell can still be pressed.
    expect(button.getBoundingClientRect()).toEqual(at);
    expect(box(stage).bottom).toBe(usual.bottom);
    expect(pressable()).toBe(close);
    button.blur();
    button.click(); // closes the other one
    await expect.poll(() => box(stage)).toEqual(usual);
    expect(button.getBoundingClientRect()).toEqual(at);
  });

  test.each([
    ['a table', 1280, orders(), 'table'],
    ['a table', 390, orders(), 'table'],
    ['a very wide table', 1280, long, 'table'],
    ['a very wide table', 390, long, 'table'],
    ['a label, on both sides', 1280, centred, 'b'],
    ['a label, on both sides', 390, centred, 'b'],
  ])(
    '%s, at %i px: all of it, and the words',
    async (_, width, caseDef, element) => {
      const { host, box } = await open(caseDef, width);
      const stage = host.querySelector('.rcg-focus-stage-wrap')!;
      // It scrolls only where it has to: that would cut off what opens above it later.
      const fits = width === 1280 && caseDef !== long;
      await expect
        .poll(() => getComputedStyle(stage).overflow)
        .toBe(fits ? 'visible' : 'auto');
      const panel = box('.rcg-focus');
      const cell = box(`.rcg-focus [data-chaos-cell] ${element}`);
      const frame = stage.getBoundingClientRect();
      expect(cell.width).toBeGreaterThan(330);

      // Its left end is there. The right one is too, or comes when it is scrolled.
      expect(cell.left).toBeGreaterThanOrEqual(frame.left);
      expect(cell.right <= frame.right).toBe(fits);
      stage.scrollLeft = 1e6;
      const end = box(`.rcg-focus [data-chaos-cell] ${element}`).right;
      expect(end).toBeLessThanOrEqual(frame.right);

      // Nothing of it is over the words, and those are inside the panel.
      const side = box('.rcg-focus-side');
      expect(side.left >= frame.right || side.top >= frame.bottom).toBe(true);
      for (const part of [frame, side, box('.rcg-focus-findings li')]) {
        expect(part.left).toBeGreaterThanOrEqual(panel.left);
        expect(part.right).toBeLessThanOrEqual(panel.right);
      }
      if (element === 'b')
        expect(box('.rcg-focus .tip').top).toBeGreaterThanOrEqual(frame.top);
    },
  );
});
