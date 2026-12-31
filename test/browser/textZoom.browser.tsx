// font-200: rem, em and % text at twice the size, in runGallery and on a live
// page, with nothing outside the cell changed.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import {
  defineCase,
  formatGallery,
  Gallery,
  runGallery,
  type GalleryCase,
  type GalleryOptions,
  type GalleryReport,
} from '../../src/gallery';

const html = document.documentElement;
const only: GalleryOptions = { conditions: ['font-200'], quietMs: 5 };

const added: Element[] = [];
const css = (text: string) => {
  const style = document.createElement('style');
  style.textContent = text;
  added.push(document.head.appendChild(style));
};
afterEach(() => {
  added.splice(0).forEach((el) => el.remove());
  html.removeAttribute('style');
  document.body.removeAttribute('style');
});

/** A button that cuts off its label once the label outgrows 100 px. */
const Save = ({ children, size }: { children: string; size: string }) => (
  <button
    style={{
      font: `${size} sans-serif`,
      width: 100,
      overflow: 'hidden',
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </button>
);
const save = (size: string) =>
  defineCase(Save, {
    id: size,
    base: { children: 'Save draft', size },
    text: ['children'],
  });

const at200 = (report: GalleryReport, id?: string) =>
  report.cells.find(
    (c) => c.condition === 'font-200' && (id === undefined || c.case === id),
  )!;

/** Mounts `<Gallery>` until it has its report, and hands over the page. */
async function live(
  cases: GalleryCase[],
  options: GalleryOptions,
  look: (report: GalleryReport, host: HTMLElement) => void | Promise<void>,
) {
  const host = document.body.appendChild(document.createElement('div'));
  added.push(host);
  const root = createRoot(host);
  try {
    const report = await new Promise<GalleryReport>((done) =>
      root.render(
        <Gallery
          cases={cases}
          replayLinks={false}
          {...options}
          onReport={done}
        />,
      ),
    );
    await look(report, host);
  } finally {
    root.unmount();
  }
}

const cellOf = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-chaos-cell="${id}/font-200"]`)!;
const until = async (check: () => unknown) => {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > 10_000) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('what grows', () => {
  test('text in rem that no longer fits is a finding, and text that fits is clean', async () => {
    const Wraps = ({ label }: { label: string }) => (
      <p style={{ fontSize: '1rem', margin: '0.5rem' }}>{label}</p>
    );
    const report = await runGallery(
      [
        save('1rem'),
        defineCase(Wraps, { base: { label: 'Save draft' }, text: ['label'] }),
      ],
      only,
    );
    expect(at200(report, '1rem')).toMatchObject({
      status: 'broken',
      unreached: [],
      findings: [{ kind: 'clipped', selector: 'button' }],
    });
    expect(at200(report, 'wraps').status).toBe('clean');
  });

  test('text in px stays unreached, and the message says what does grow', async () => {
    const cell = at200(await runGallery([save('16px')], only));
    expect(cell.status).toBe('unreached');
    expect(cell.unreached).toEqual([
      'The text did not grow: “Save draft” stayed 16px. ' +
        "font-200 doubles the font size of the page's root and of the container, so only text sized in rem, em or % grows, as with a reader's own font size setting; " +
        'size it in rem or em, or skip font-200 for this case',
    ]);
  });

  test.each([
    ['', ''],
    ['html { font-size: 62.5% }', 'body { font-size: 1.6rem }'],
    ['html { font-size: 18px !important }', 'body { font-size: 14px }'],
    [
      'html { font-size: 20px }',
      'body { font-size: 1em; line-height: 1.5rem }',
    ],
    ['', 'body, div { font-size: 15px }'],
    // Every style change on this page is a transition.
    ['*, ::before { transition: all 5s }', 'body { font-size: 1.1rem }'],
  ])(
    'it grows to exactly twice its size on a page with "%s %s"',
    async (a, b) => {
      css(`${a}\n${b}`);
      const seen = new Map<string, Record<string, string>>();
      const units = {
        rem: '1rem',
        em: '0.875em',
        percent: '120%',
        calc: 'calc(0.5rem + 0.5em)',
        px: '13px',
      };
      const Units = () => (
        <section>
          {Object.entries(units).map(([name, fontSize]) => (
            <p key={name} style={{ fontSize }}>
              {name} <b style={{ fontSize: '1em' }}>{name}</b>
            </p>
          ))}
        </section>
      );
      // axe is handed the cell as it stands between two measurements.
      const axe = {
        run: async (cell: Element) => {
          const id = cell.getAttribute('data-chaos-cell')!;
          const sizes: Record<string, string> = {};
          for (const p of cell.querySelectorAll('p'))
            sizes[p.textContent!.split(' ')[0]!] =
              `${parseFloat(getComputedStyle(p.querySelector('b')!).fontSize).toFixed(2)}`;
          seen.set(id, sizes);
          return { violations: [] };
        },
      };
      const report = await runGallery([defineCase(Units, { base: {} })], {
        ...only,
        axe,
      });
      const before = seen.get('units/base')!;
      const after = seen.get('units/font-200')!;
      for (const name of ['rem', 'em', 'percent', 'calc'])
        expect([name, Number(after[name]) / Number(before[name])]).toEqual([
          name,
          expect.closeTo(2, 2),
        ]);
      expect(after.px).toBe(before.px);
      expect(at200(report).unreached[0]).toMatch(
        /^2 of 10 pieces of text did not grow: “px” stayed 13px/,
      );
    },
  );

  test('sizes that a script takes from the page, at once and later, are the larger ones', async () => {
    const widths: Record<string, number[]> = { base: [], 'font-200': [] };
    function Measured() {
      const ref = useRef<HTMLSpanElement>(null);
      const [late, setLate] = useState(false);
      const record = () => {
        const id = ref.current!.closest('[data-chaos-cell]')!;
        widths[id.getAttribute('data-chaos-cell')!.split('/')[1]!]!.push(
          ref.current!.getBoundingClientRect().width,
        );
      };
      useLayoutEffect(record, []);
      useEffect(() => {
        const timer = setTimeout(() => setLate(true), 30);
        return () => clearTimeout(timer);
      }, []);
      useEffect(() => {
        if (!late) return;
        const timer = setTimeout(record, 0);
        return () => clearTimeout(timer);
      }, [late]);
      return (
        <span
          ref={ref}
          style={{ display: 'inline-block', padding: '1rem', width: '5rem' }}
        >
          {late && <i style={{ fontSize: '1rem' }}>late</i>}
        </span>
      );
    }
    const report = await runGallery([defineCase(Measured, { base: {} })], {
      ...only,
      quietMs: 60,
    });
    expect(report.ok, formatGallery(report)).toBe(true);
    expect(widths).toEqual({ base: [112, 112], 'font-200': [224, 224] });
  });

  test('the way round from issue #88 still gives the right verdict', async () => {
    const report = await runGallery(
      [save('0.75rem'), save('1rem'), save('1em')],
      {
        ...only,
        wrap: (node, cell) => {
          const big = cell.condition === 'font-200';
          html.style.fontSize = big ? '200%' : '';
          document.body.style.fontSize = big ? '50%' : '';
          return node;
        },
      },
    );
    expect(report.cells.map((c) => c.status)).toEqual([
      'clean',
      'broken',
      'clean',
      'broken',
      'clean',
      'broken',
    ]);
  });
});

describe('the page around the cell', () => {
  const STYLE = 'color: rgb(1, 2, 3); font-size: 18px;';
  const Rem = ({ boom }: { boom?: boolean }) => {
    if (boom) throw new Error('boom');
    return <p style={{ fontSize: '1rem' }}>text</p>;
  };

  test.each([
    ['nothing', undefined],
    ['a font size', STYLE],
    ['an important one', 'color: red; font-size: 18px !important;'],
    ['a font', 'font: italic 18px / 1.5 serif;'],
    ['an empty attribute', ''],
  ])('puts back what the root had: %s', async (_, style) => {
    const set = () =>
      style === undefined
        ? html.removeAttribute('style')
        : html.setAttribute('style', style);
    const rootDuringAxe: (string | null)[] = [];
    const axe = {
      run: async () => {
        rootDuringAxe.push(html.getAttribute('style'));
        return { violations: [] };
      },
    };
    set();
    const report = await runGallery(
      [defineCase(Rem, { base: {} }), defineCase(Rem, { base: {}, id: 'b' })],
      { ...only, axe },
    );
    expect(report.ok, formatGallery(report)).toBe(true);
    const own = style ?? null;
    expect(html.getAttribute('style')).toBe(own);
    // Never larger while something else on the page can run.
    expect(rootDuringAxe).toEqual([own, own, own, own]);
    expect(document.querySelector('[data-chaos-zoom], [data-chaos-cell]')).toBe(
      null,
    );
  });

  test('a style that a theme sets on the root while the cell mounts stays', async () => {
    html.setAttribute('style', STYLE);
    const Theme = () => {
      useLayoutEffect(() => {
        html.style.colorScheme = 'dark';
      }, []);
      return <p style={{ fontSize: '1rem' }}>text</p>;
    };
    const report = await runGallery([defineCase(Theme, { base: {} })], {
      ...only,
      wrap: (node) => {
        html.style.colorScheme = '';
        return node;
      },
    });
    expect(at200(report).status).toBe('clean');
    expect(html.getAttribute('style')).toBe(`${STYLE} color-scheme: dark;`);
  });

  test('puts it back after a crash, a throwing wrap, a rejecting axe and an abort', async () => {
    html.setAttribute('style', STYLE);
    const styles = document.querySelectorAll('style').length;
    const same = () => {
      expect(html.getAttribute('style')).toBe(STYLE);
      expect(document.querySelectorAll('style').length).toBe(styles);
    };
    const crash = await runGallery(
      [
        defineCase(Rem, { base: { boom: true } }),
        defineCase(Rem, { base: {}, id: 'next' }),
      ],
      only,
    );
    expect(at200(crash, 'rem').findings[0]!.kind).toBe('crash');
    expect(at200(crash, 'next').status).toBe('clean');
    same();

    const cases = [defineCase(Rem, { base: {} })];
    await expect(
      runGallery(cases, {
        ...only,
        wrap: (node, cell) => {
          if (cell.condition === 'font-200') throw new Error('no provider');
          return node;
        },
      }),
    ).rejects.toThrow('no provider');
    same();

    let runs = 0;
    await expect(
      runGallery(cases, {
        ...only,
        axe: {
          run: async () => {
            if (runs++) throw new Error('axe failed');
            return { violations: [] };
          },
        },
      }),
    ).rejects.toThrow('axe failed');
    same();

    const stop = new AbortController();
    await expect(
      runGallery([...cases, defineCase(Rem, { base: {}, id: 'b' })], {
        ...only,
        signal: stop.signal,
        onCell: (cell) =>
          cell.condition === 'font-200' && stop.abort(new Error('enough')),
      }),
    ).rejects.toThrow('enough');
    same();
  });

  test('two galleries at once do not see each other', async () => {
    const run = () => runGallery([save('0.75rem'), save('1rem')], only);
    const [alone] = [await run()];
    const [a, b] = await Promise.all([run(), run()]);
    expect(a).toEqual(alone);
    expect(b).toEqual(alone);
  });

  test('a live gallery moves nothing on its page, and gives the verdicts of runGallery', async () => {
    css(`
      .before::before { content: 'New'; font-size: 0.75rem; margin-right: 1rem }
      .field { padding: 0.5rem 1rem; border: 1px solid; transition: all 0.2s }
      .force { font-size: 1.25rem !important }
    `);
    const Badge = ({ label }: { label: string }) => (
      <div className="field">
        <b className="before">{label}</b> <i className="force">{label}</i>
      </div>
    );
    const cases = [
      save('1rem'),
      save('16px'),
      save('0.875em'),
      defineCase(Badge, { base: { label: 'Inbox' }, text: ['label'] }),
    ];
    const probe = document.body.appendChild(document.createElement('div'));
    added.push(probe);
    probe.style.cssText =
      'width: 10rem; height: 2rem; font-size: 1rem; transition: all 0.2s; overflow: auto';
    probe.innerHTML = '<div style="height: 50rem">scrolls</div>';
    probe.scrollTop = 300;
    // Both are told of what was painted, not of what was put back before that.
    let sizes = 0;
    const observer = new ResizeObserver(() => sizes++);
    observer.observe(probe);
    observer.observe(html);
    await until(() => sizes);
    observer.unobserve(html);
    sizes = 0;
    let watching = true;
    const frames = new Set<string>();
    const look = () => {
      frames.add(
        `${getComputedStyle(html).fontSize} ${getComputedStyle(probe).width} ${probe.scrollTop}`,
      );
      if (watching) requestAnimationFrame(look);
    };
    look();

    const expected = await runGallery(cases, only);
    expect(expected.cells.map((c) => c.status)).toEqual([
      'clean',
      'broken',
      'clean',
      'unreached',
      'clean',
      'broken',
      'clean',
      'clean',
    ]);
    await live(cases, only, async (report, host) => {
      expect(report).toEqual(expected);
      const base = host.querySelector('[data-chaos-cell="badge/base"]')!;
      const cell = cellOf(host, 'badge');
      // It stays on screen as it was judged.
      const size = (root: Element, selector: string, pseudo?: string) => {
        const style = getComputedStyle(root.querySelector(selector)!, pseudo);
        return [style.fontSize, style.marginRight, style.paddingLeft];
      };
      expect(size(base, '.before', '::before')).toEqual([
        '12px',
        '16px',
        '0px',
      ]);
      expect(size(cell, '.before', '::before')).toEqual([
        '24px',
        '32px',
        '0px',
      ]);
      expect(size(cell, '.field')).toEqual(['32px', '0px', '32px']);
      expect(size(cell, '.force')).toEqual(['40px', '0px', '0px']);

      // Opened alone, it is judged the same.
      cellOf(host, '1rem').closest<HTMLElement>('.rcg-cell')!.click();
      await until(() => host.querySelector('.rcg-focus .rcg-replay'));
      expect(host.querySelector('.rcg-focus .rcg-verdict')!.textContent).toBe(
        '1 finding',
      );
      expect(
        getComputedStyle(host.querySelector('.rcg-focus .rcg-host button')!)
          .fontSize,
      ).toBe('32px');
    });
    watching = false;
    observer.disconnect();
    expect([...frames]).toEqual(['16px 160px 300']);
    expect(sizes).toBe(0);
    expect(document.querySelector('[data-chaos-zoom]')).toBe(null);
  });

  test('a live cell keeps its size when its component changes later', async () => {
    function More() {
      const [open, setOpen] = useState(false);
      return (
        <div style={{ fontSize: '1rem' }}>
          <button onClick={() => setOpen(true)}>More</button>
          {open && <p style={{ fontSize: '1.5rem', margin: 0 }}>Opened</p>}
        </div>
      );
    }
    await live([defineCase(More, { base: {} })], only, async (_, host) => {
      const cell = cellOf(host, 'more');
      const height = cell.getBoundingClientRect().height;
      cell.querySelector('button')!.click();
      await until(() => cell.querySelector('p'));
      await until(
        () => getComputedStyle(cell.querySelector('p')!).fontSize === '48px',
      );
      expect(cell.getBoundingClientRect().height).toBeGreaterThan(height + 40);
      expect(html.hasAttribute('style')).toBe(false);
    });
  });

  test('a live cell shows the layout that was judged, also behind a container query', async () => {
    // 320 px is 20rem, and 10rem at twice the size.
    css(`
      .box { container-type: inline-size }
      .short, .short-too::after { display: none; content: 'S' }
      @container (max-width: 15rem) {
        .full { display: none }
        .short, .short-too::after { display: inline; color: rgb(1, 2, 3) }
      }
    `);
    const Label = () => (
      <div className="box">
        <p style={{ fontSize: '1rem' }}>
          <span className="full">Save this draft</span>
          <span className="short">Save</span>
          <i className="short-too" />
        </p>
      </div>
    );
    await live([defineCase(Label, { base: {} })], only, (_, host) => {
      const cell = cellOf(host, 'label');
      const look = (selector: string, pseudo?: string) => {
        const style = getComputedStyle(cell.querySelector(selector)!, pseudo);
        return [style.display, style.color];
      };
      expect(look('.full')[0]).toBe('none');
      expect(look('.short')).toEqual(['inline', 'rgb(1, 2, 3)']);
      expect(look('.short-too', '::after')).toEqual(['inline', 'rgb(1, 2, 3)']);
    });
  });

  test('a live cell still answers the pointer and the keyboard, and what moves goes on', async () => {
    css(`
      .go { font-size: 1rem; padding: 0.5rem; transition: color 5s }
      .go:hover { font-size: 1.5rem; padding: 1rem; color: red }
      .go:focus { margin-left: 2rem }
      .bar { width: 5rem; height: 1rem; animation: slide 2s linear infinite }
      @keyframes slide { to { transform: translateX(100%) } }
    `);
    const Go = () => (
      <div>
        <button className="go">Go</button>
        <div className="bar" />
      </div>
    );
    await live([defineCase(Go, { base: {} })], only, async (_, host) => {
      const cell = cellOf(host, 'go');
      const button = cell.querySelector('button')!;
      const style = getComputedStyle(button);
      const now = () => [style.fontSize, style.paddingTop, style.marginLeft];
      expect(now()).toEqual(['32px', '16px', '0px']);
      // The name of the cell around it, by which it is found, says so.
      await until(() => cell.closest('.rcg-cell.is-clean'));
      await userEvent.hover(button);
      await until(() => style.fontSize === '48px');
      expect(now()).toEqual(['48px', '32px', '0px']);
      expect(button.getAnimations()).toHaveLength(1); // the colour, on its way
      await userEvent.unhover(button);
      await until(() => style.fontSize === '32px');
      button.focus();
      await until(() => style.marginLeft === '64px');

      const bar = getComputedStyle(cell.querySelector('.bar')!);
      const at = bar.transform;
      await until(() => bar.transform !== at);
      expect(bar.width).toBe('160px');
    });
  });

  test('a panel that would not need to scroll at twice the size keeps its place', async () => {
    css('.panel { width: 20rem; overflow: auto; scroll-behavior: smooth }');
    const around = document.body.appendChild(document.createElement('div'));
    added.push(around);
    const strip =
      '<div class="panel"><div style="width: 500px">wide</div></div>';
    around.innerHTML = `${strip}<div></div>`;
    const shadow = around.lastElementChild!.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>.panel { width: 20rem; overflow: auto }</style>${strip}`;
    const panels = [around, shadow].map((at) => at.querySelector('.panel')!);
    for (const panel of panels)
      panel.scrollTo({ left: 180, behavior: 'instant' });
    const places = () => panels.map((panel) => panel.scrollLeft);
    expect(places()).toEqual([180, 180]);
    await live([save('1rem')], only, () => {
      expect(places()).toEqual([180, 180]);
    });
    await runGallery([save('1rem')], only);
    expect(places()).toEqual([180, 180]);
  });

  test('a transition of a live cell runs, whatever it moves', async () => {
    css(`
      .go { font-size: 1rem; padding: 0.5rem; transition: all 0.5s linear }
      /* Not so far that the pointer is no longer over it. */
      .px:hover { transform: translateX(10px) }
      .rem:hover { transform: translateX(0.25rem) }
      .size:hover { padding: 1rem }
    `);
    const Go = () => (
      <div>
        {['px', 'rem', 'size'].map((name) => (
          <button key={name} className={`go ${name}`}>
            {name}
          </button>
        ))}
      </div>
    );
    await live([defineCase(Go, { base: {} })], only, async (_, host) => {
      const cell = cellOf(host, 'go');
      await until(() => cell.closest('.rcg-cell.is-clean'));
      const ends = { px: 10, rem: 8, size: 32 };
      for (const [name, end] of Object.entries(ends)) {
        const button = cell.querySelector(`.${name}`)!;
        const style = getComputedStyle(button);
        const read = () =>
          name === 'size'
            ? parseFloat(style.paddingLeft)
            : new DOMMatrix(style.transform).m41;
        const rest = read();
        for (const [move, to] of [
          [() => userEvent.hover(button), end],
          [() => userEvent.unhover(button), rest],
        ] as const) {
          const from = read();
          const seen: number[] = [];
          let on = true;
          const look = () => {
            seen.push(read());
            if (on) requestAnimationFrame(look);
          };
          look();
          await move();
          await until(() => read() === to);
          on = false;
          const between = seen.filter(
            (x) => x > Math.min(from, to) && x < Math.max(from, to),
          );
          expect([name, to, between.length > 0]).toEqual([name, to, true]);
        }
      }
    });
  });

  test('a live cell follows the width of the window', async () => {
    css('html { font-size: calc(10px + 1vw) }');
    const Text = () => <p style={{ fontSize: 'calc(1rem + 1vw)' }}>text</p>;
    try {
      await live([defineCase(Text, { base: {} })], only, async (_, host) => {
        const text = getComputedStyle(cellOf(host, 'text').querySelector('p')!);
        const root = getComputedStyle(html);
        const right = () => 2 * parseFloat(root.fontSize) + innerWidth / 100;
        expect(parseFloat(text.fontSize)).toBeCloseTo(right(), 1);
        const before = innerWidth;
        await page.viewport(700, 900);
        await until(() => innerWidth !== before);
        await until(() => Math.abs(parseFloat(text.fontSize) - right()) < 0.1);
      });
    } finally {
      await page.viewport(1280, 900);
    }
  });
});
