// Regressions from the PR #73 review: each test failed before its fix.
import {
  Profiler,
  StrictMode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test } from 'vitest';
import {
  defineCase,
  formatGallery,
  Gallery,
  runGallery,
  type GalleryProps,
  type GalleryReport,
} from '../../src/gallery';
import { planCell } from '../../src/gallery/conditions';
import { detectLayout } from '../../src/gallery/detect';

const once = { conditions: ['base'] as const, quietMs: 5 };
const status = (report: GalleryReport) =>
  report.cells.map((c) => [
    c.condition,
    c.status,
    c.findings.map((f) => [f.kind, f.inBase]),
  ]);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (check: () => unknown, ms = 10000) => {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > ms) throw new Error('timed out');
    await wait(20);
  }
};

let box: HTMLElement | undefined;
afterEach(() => {
  box?.remove();
  box = undefined;
});
const layout = (html: string) => {
  box = document.body.appendChild(document.createElement('div'));
  box.style.cssText =
    'position:relative;width:320px;font:14px/1.4 sans-serif;display:flow-root';
  box.innerHTML = html;
  return detectLayout(box).map((d) => [d.kind, d.detail]);
};

describe('settling', () => {
  test('a webfont still loading at the timeout makes the cell unreached', async () => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = `@font-face { font-family: LateFont; src: url(/__slow/font.woff2?${Math.random()}) format("woff2"); }`;
    function Late() {
      return <span style={{ font: '16px LateFont, monospace' }}>WWWW</span>;
    }
    const report = await runGallery([defineCase(Late, { base: {} })], {
      ...once,
      timeoutMs: 100,
    });
    style.remove();
    expect(report.cells[0]!.status).toBe('unreached');
    expect(report.cells[0]!.unreached[0]).toMatch(
      /^did not settle within 100 ms \(a webfont was still loading\)/,
    );
    expect(report.ok).toBe(false);
  });

  test('an image still loading at the timeout makes the cell unreached', async () => {
    function Slow() {
      return (
        <img
          width={42}
          height={42}
          alt=""
          src={`/__slow/late.png?${Math.random()}`}
        />
      );
    }
    const report = await runGallery([defineCase(Slow, { base: {} })], {
      ...once,
      timeoutMs: 100,
    });
    expect(report.cells[0]!.unreached[0]).toMatch(/1 image was still loading/);
  });
});

describe('cleanup and console attribution', () => {
  const original = console.error;

  test('a throwing wrap restores console.error and leaves nothing mounted', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    await expect(
      runGallery([defineCase(() => <p>hi</p>, { base: {}, id: 'x' })], {
        ...once,
        container: host,
        wrap: () => {
          throw new Error('bad wrapper');
        },
      }),
    ).rejects.toThrow('bad wrapper');
    expect(console.error).toBe(original);
    expect(host.childElementCount).toBe(0);
    host.remove();
  });

  test('a rejecting axe unmounts the cell, so its effects are cleaned up', async () => {
    let live = 0;
    function Effect() {
      useEffect(() => {
        live++;
        return () => {
          live--;
        };
      }, []);
      return <div>mounted</div>;
    }
    const host = document.body.appendChild(document.createElement('div'));
    await expect(
      runGallery([defineCase(Effect, { base: {} })], {
        ...once,
        container: host,
        axe: {
          run: async () => {
            throw new Error('axe unavailable');
          },
        },
      }),
    ).rejects.toThrow('axe unavailable');
    expect(live).toBe(0);
    expect(host.childElementCount).toBe(0);
    host.remove();
  });

  test('overlapping runs restore console.error and keep their own errors', async () => {
    const [a, b] = await Promise.all([
      runGallery(
        [
          defineCase(
            () => {
              console.error('first');
              return null;
            },
            { base: {}, id: 'a' },
          ),
        ],
        { ...once, quietMs: 25 },
      ),
      runGallery(
        [
          defineCase(
            () => {
              console.error('second');
              return null;
            },
            { base: {}, id: 'b' },
          ),
        ],
        { ...once, quietMs: 150 },
      ),
    ]);
    expect(console.error).toBe(original);
    expect(a.findings.map((f) => f.detail)).toEqual(['console.error: first']);
    expect(b.findings.map((f) => f.detail)).toEqual(['console.error: second']);
  });

  test("a mounted cell's later console.error does not fail the next cell", async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let done!: (r: GalleryReport) => void;
    const ready = new Promise<GalleryReport>((r) => (done = r));
    const noisy = defineCase(
      () => {
        useEffect(() => {
          const t = setInterval(() => console.error('from ticker A'), 20);
          return () => clearInterval(t);
        }, []);
        return <div>A</div>;
      },
      { base: {}, id: 'a' },
    );
    const quiet = defineCase(() => <div>B</div>, { base: {}, id: 'b' });
    const silence = console.error;
    console.error = () => {}; // the ticker's later calls reach the real console
    try {
      root.render(
        <Gallery
          cases={[noisy, quiet]}
          conditions={['base']}
          quietMs={80}
          replayLinks={false}
          onReport={done}
        />,
      );
      const report = await ready;
      expect(report.cells.find((c) => c.case === 'b')!.status).toBe('clean');
    } finally {
      root.unmount();
      host.remove();
      console.error = silence;
    }
  });
});

describe('replay', () => {
  test("the replay uses the grid's baseline, so font-200 on px text stays unreached", async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let done!: (r: GalleryReport) => void;
    const ready = new Promise<GalleryReport>((r) => (done = r));
    root.render(
      <Gallery
        cases={[
          defineCase(() => <div style={{ fontSize: 16 }}>fixed size</div>, {
            base: {},
            id: 'px',
          }),
        ]}
        conditions={['font-200']}
        quietMs={5}
        replayLinks={false}
        onReport={done}
      />,
    );
    const report = await ready;
    expect(report.cells[1]!.status).toBe('unreached');
    host.querySelectorAll<HTMLElement>('.rcg-cell')[1]!.click();
    await until(() => host.querySelector('.rcg-focus .rcg-replay'));
    expect(host.querySelector('.rcg-focus .rcg-verdict')!.textContent).toBe(
      'Unreached: proves nothing',
    );
    root.unmount();
    host.remove();
  });

  test('an open cell that crashed on replaced text says how to keep a field', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const Status = ({ rows }: { rows: { status: string }[] }) => (
      <b>{{ paid: ['Paid'] }[rows[0]!.status as 'paid'][0]}</b>
    );
    const ready = new Promise<GalleryReport>((onReport) =>
      root.render(
        <Gallery
          cases={[
            defineCase(Status, {
              base: { rows: [{ status: 'paid' }] },
              data: ['rows'],
            }),
          ]}
          conditions={['emoji']}
          quietMs={5}
          replayLinks={false}
          onReport={onReport}
        />,
      ),
    );
    expect((await ready).findings.map((f) => f.kind)).toEqual(['crash']);
    host.querySelectorAll<HTMLElement>('.rcg-cell')[1]!.click();
    await until(() => host.querySelector('.rcg-focus .rcg-replay'));
    expect(host.querySelector('.rcg-focus')!.textContent).toContain(
      "Hint: add keep: ['status'] to the case if status holds codes",
    );
    root.unmount();
    host.remove();
  });

  test('switching wrap re-runs an open replay with the new wrapper', async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let report: GalleryReport | undefined;
    const cases = [
      defineCase(() => <span>OK</span>, { base: {}, id: 'switch' }),
    ];
    const conditions = ['base'] as const;
    const render = (bug: boolean) =>
      root.render(
        <Gallery
          cases={cases}
          conditions={conditions}
          quietMs={5}
          replayLinks={false}
          wrap={(node: ReactNode) =>
            bug ? (
              <div
                style={{ width: 10, overflow: 'hidden', whiteSpace: 'nowrap' }}
              >
                Really long text {node}
              </div>
            ) : (
              node
            )
          }
          onReport={(r) => (report = r)}
        />,
      );
    render(true);
    await until(() => report);
    host.querySelector<HTMLElement>('.rcg-cell')!.click();
    await until(() => host.querySelector('.rcg-focus .rcg-replay'));
    expect(host.querySelector('.rcg-focus .rcg-verdict')!.textContent).toBe(
      '1 finding',
    );
    report = undefined;
    render(false);
    await until(() => report);
    await until(
      () =>
        host.querySelector('.rcg-focus .rcg-verdict')?.textContent ===
        'Nothing broke',
    );
    root.unmount();
    host.remove();
  });
});

describe('unmounting a live cell', () => {
  // React refuses to unmount a root from an effect's cleanup and logs
  // "Attempted to synchronously unmount a root while React was already
  // rendering", so a cell goes in its turn, before the next one is mounted.
  test.each([false, true])(
    'opening, replaying, reseeding and closing log nothing, and cells never overlap (StrictMode: %s)',
    async (strict) => {
      const host = document.body.appendChild(document.createElement('div'));
      const root = createRoot(host);
      const live = new Map<string, number>();
      let mounts = 0;
      const overlaps: string[] = [];
      const Cell = ({ name }: { name: string }) => {
        const at = useRef<HTMLParagraphElement>(null);
        useLayoutEffect(() => {
          // The grid keeps one of each cell; only its own slot must be empty.
          const slot = at.current!.closest('.rcg-host')!;
          if (slot.childElementCount > 1) overlaps.push(name);
          mounts++;
          live.set(name, (live.get(name) ?? 0) + 1);
          return () => {
            live.set(name, live.get(name)! - 1);
          };
        }, [name]);
        return <p ref={at}>{name}</p>;
      };
      const cases = ['one', 'two'].map((id) =>
        defineCase(Cell, { base: { name: id }, id, name: id }),
      );
      const conditions = ['base', 'narrow'] as const;
      let reports = 0;
      const render = (seed: string) => {
        const gallery = (
          <Gallery
            cases={cases}
            seed={seed}
            conditions={conditions}
            quietMs={5}
            replayLinks={false}
            onReport={() => reports++}
          />
        );
        root.render(strict ? <StrictMode>{gallery}</StrictMode> : gallery);
      };
      const logged: unknown[][] = [];
      const original = console.error;
      console.error = (...args) => logged.push(args);
      const replayed = () =>
        until(() => host.querySelector('.rcg-focus .rcg-replay'));
      const press = (label: string) =>
        [...host.querySelectorAll<HTMLElement>('.rcg-focus button')]
          .find((b) => (b.ariaLabel ?? b.textContent) === label)!
          .click();
      const total = () => [...live.values()].reduce((a, b) => a + b, 0);
      try {
        render('a');
        await until(() => reports === 1);
        const cells = host.querySelectorAll<HTMLElement>('.rcg-cell');
        cells[1]!.click();
        await replayed();
        const before = mounts;
        press('Replay');
        await until(() => mounts > before);
        await replayed();
        cells[2]!.click(); // another cell, straight from an open one
        await until(() =>
          host.querySelector('.rcg-focus[aria-label^="two"] .rcg-replay'),
        );
        expect(total()).toBe(5); // four in the grid and the replay
        render('b'); // re-runs the grid and the open replay
        await until(() => reports === 2);
        await replayed();
        press('Close');
        await until(() => total() === 4);
        root.unmount();
        await until(() => total() === 0);
      } finally {
        console.error = original;
        root.unmount();
        host.remove();
      }
      expect(logged.map((args) => String(args[0]))).toEqual([]);
      expect(overlaps).toEqual([]);
    },
  );

  // #100. React takes the panel off the page first, and runs the cleanup of its
  // effects later. If the page is slow to draw, the browser tells the panel's
  // ResizeObserver in between, before that cleanup has stopped it.
  describe.each([false, true])(
    'with a cell open (StrictMode: %s)',
    (strict) => {
      let close = () => {};
      afterEach(() => close());

      async function open() {
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        const thrown: string[] = [];
        const onError = (event: ErrorEvent) => thrown.push(event.message);
        window.addEventListener('error', onError);
        const original = console.error;
        console.error = (...args) => thrown.push(args.join(' '));
        close = () => {
          console.error = original;
          window.removeEventListener('error', onError);
          root.unmount();
          host.remove();
        };
        const Wide = () => <p style={{ width: 2000 }}>Wider than the panel</p>;
        const cases = [defineCase(Wide, { base: {}, id: 'wide' })];
        const conditions = ['base'] as const;
        const waiting = new Promise<never>(() => {});
        const Wait = () => {
          throw waiting;
        };
        let panel: Element | null = null;
        /** React calls it as it puts each change on the page. */
        const slow = () => {
          if (!panel || panel.isConnected) return;
          panel = null;
          const start = performance.now();
          while (performance.now() - start < 60);
        };
        const show = (
          what: 'gallery' | 'another page' | 'loading',
          run = 0,
        ) => {
          const page = (
            <Profiler id="page" onRender={slow}>
              <Suspense fallback="Loading">
                {what === 'loading' && <Wait />}
                {what === 'another page' ? (
                  <p>Another page</p>
                ) : (
                  <Gallery
                    cases={cases}
                    conditions={conditions}
                    quietMs={5}
                    replayLinks={false}
                    runKey={run}
                  />
                )}
              </Suspense>
            </Profiler>
          );
          root.render(strict ? <StrictMode>{page}</StrictMode> : page);
        };
        const scrolls = () => host.querySelector('.rcg-focus .is-scrolling');
        show('gallery');
        await until(() => host.querySelector('.rcg-cell.is-broken'));
        host.querySelector<HTMLElement>('.rcg-cell')!.click();
        await until(scrolls);
        panel = host.querySelector('.rcg-focus')!;
        return { host, show, scrolls, thrown, gone: () => until(() => !panel) };
      }

      test('another page in its place: nothing is thrown or logged', async () => {
        const { host, show, thrown, gone } = await open();
        show('another page');
        await gone();
        await wait(100);
        expect(host.textContent).toBe('Another page');
        expect(thrown).toEqual([]);
      });

      test('another run, with a new panel: nothing is thrown or logged', async () => {
        const { show, scrolls, thrown, gone } = await open();
        show('gallery', 1);
        await gone();
        await until(scrolls);
        expect(thrown).toEqual([]);
      });

      test('a page that waits for data: nothing is thrown or logged, and the panel comes back', async () => {
        const { host, show, scrolls, thrown } = await open();
        const loading = () => host.textContent!.includes('Loading');
        show('loading');
        await until(loading);
        await wait(100);
        show('gallery');
        await until(() => !loading());
        await wait(100);
        await until(scrolls); // under StrictMode the gallery runs again first
        expect(thrown).toEqual([]);
      });
    },
  );
});

describe('<Gallery> while it runs', () => {
  const conditions = ['base', 'long-text', 'unbreakable'] as const;
  const Name = ({ name }: { name: string }) => (
    <p style={{ width: 120 }}>{name}</p>
  );
  const cases = ['one', 'two', 'three'].map((id) =>
    defineCase(Name, { base: { name: 'Ann Lee' }, text: ['name'], id }),
  );
  const closing: (() => void)[] = [];
  afterEach(() => {
    closing.splice(0).forEach((close) => close());
  });

  /** Shows a gallery, and calls `onMount` with every cell so far as each one mounts. */
  function start(
    onMount: (mounts: string[]) => void = () => {},
    props: Partial<GalleryProps> = {},
  ) {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    closing.push(() => {
      root.unmount();
      host.remove();
    });
    const mounts: string[] = [];
    const Cell = ({ id, children }: { id: string; children: ReactNode }) => {
      useEffect(() => {
        mounts.push(id);
        onMount(mounts);
      }, [id]);
      return children;
    };
    const wrap = (
      node: ReactNode,
      info: { case: string; condition: string },
    ) => <Cell id={`${info.case}/${info.condition}`}>{node}</Cell>;
    const reports: GalleryReport[] = [];
    const waiting = new Promise<never>(() => {});
    const Wait = () => {
      throw waiting;
    };
    const show = (ready: boolean) =>
      root.render(
        <Suspense fallback="Loading">
          {!ready && <Wait />}
          <Gallery
            cases={cases}
            conditions={conditions}
            wrap={wrap}
            quietMs={20}
            onReport={(report) => reports.push(report)}
            {...props}
          />
        </Suspense>,
      );
    show(true);
    return {
      host,
      mounts,
      reports,
      show,
      away: () => host.querySelector<HTMLElement>('.rcg')?.style.display,
      verdict: () => host.querySelector('.rcg-focus .rcg-verdict')?.textContent,
      done: () => until(() => reports.length),
    };
  }
  const link = (id?: string) => {
    const url = new URL(location.href);
    url.searchParams.delete('gallery-case');
    url.searchParams.delete('gallery-condition');
    if (id) {
      url.searchParams.set('gallery-case', id);
      url.searchParams.set('gallery-condition', 'unbreakable');
    }
    history.replaceState(null, '', url);
  };
  afterEach(() => link());

  // #103. A <Suspense> around the gallery hides it and empties its refs.
  test.each([1, 2, 4, 9])(
    'the page waits for data as cell %i is measured: it is measured again, and the report is the same',
    async (at) => {
      const calm = start();
      await calm.done();

      const held = start(({ length }) => length === at && held.show(false));
      await until(held.away);
      const elsewhere = start();
      await elsewhere.done(); // it is not held up
      await wait(50);
      expect(held.mounts).toHaveLength(at);
      expect(held.reports).toEqual([]);
      held.show(true);
      await held.done();
      await wait(100);
      expect(held.reports).toEqual(calm.reports);
      expect(held.mounts).toHaveLength(cases.length * conditions.length + 1);
      expect(held.host.querySelectorAll('[data-chaos-cell]')).toHaveLength(9);
      expect(held.host.querySelector('.rcg-problem')).toBeNull();
    },
  );

  test('a hidden cell that never settles does not hold up another gallery', async () => {
    function Restless() {
      const [n, next] = useState(0);
      useEffect(() => {
        const timer = setInterval(() => next((n) => n + 1), 10);
        return () => clearInterval(timer);
      }, []);
      return <p>{n}</p>;
    }
    const held = start(() => held.show(false), {
      cases: [defineCase(Restless, { base: {} })],
      timeoutMs: 9000,
    });
    await until(held.away);
    const elsewhere = start();
    await until(() => elsewhere.mounts.length, 2000);
    await elsewhere.done();
  });

  test('a finding that comes in above keeps the focus where it was', async () => {
    const Wide = ({ name }: { name: string }) => (
      <p style={{ width: 2000 }}>{name}</p>
    );
    const wide = ['one', 'two'].map((id) =>
      defineCase(Wide, { base: { name: 'Ann Lee' }, id, name: id }),
    );
    link('two');
    const linked = start(undefined, { cases: wide, quietMs: 100 });
    const button = () =>
      linked.host.querySelector<HTMLElement>('.rcg-list button')!;
    await until(button);
    const first = button();
    expect(first.textContent).toContain('two');
    first.focus();
    await until(() => button() !== first);
    expect(button().textContent).toContain('one');
    expect(document.activeElement).toBe(first);
    expect(first.textContent).toContain('two');
    await linked.done();
  });

  test('someone leaves while the page waits: nothing stays behind', async () => {
    const held = start(({ length }) => length === 2 && held.show(false));
    await until(held.away);
    closing.pop()!();
    const elsewhere = start();
    await elsewhere.done();
    expect(held.mounts).toHaveLength(2);
    expect(held.reports).toEqual([]);
    expect(held.host.querySelector('[data-chaos-cell]')).toBeNull();
  });

  test('the page waits for data as the open cell is measured', async () => {
    link('one');
    const calm = start();
    await until(calm.verdict);
    await calm.done();
    // The open cell has its turn before the same cell in the grid.
    let went = false;
    const held = start((mounts) => {
      if (went || mounts[mounts.length - 1] !== 'one/unbreakable') return;
      went = true;
      expect(
        held.host.querySelector('.rcg-focus [data-chaos-cell]'),
      ).toBeTruthy();
      held.show(false);
    });
    await until(held.away);
    await wait(100);
    held.show(true);
    await until(held.verdict);
    await held.done();
    expect(held.verdict()).toBe(calm.verdict());
    expect(held.reports).toEqual(calm.reports);
  });

  // #104. An opened cell is compared with the base cell of its own row.
  test('a replay link to the last row has its base cell checked first', async () => {
    const plain = start();
    await plain.done();
    link('three');
    const linked = start();
    await linked.done();
    await until(linked.verdict);
    expect(linked.mounts[0]).toBe('three/base');
    expect(linked.mounts.indexOf('three/unbreakable')).toBeLessThan(4);
    expect(linked.reports).toEqual(plain.reports);
    // Every cell once, and the open one in the panel too.
    expect([...linked.mounts].sort()).toEqual(
      [...plain.mounts, 'three/unbreakable'].sort(),
    );
  });

  test('a click on the last row has its base cell checked next', async () => {
    const plain = start();
    await plain.done();
    const clicked = start(({ length }) => {
      if (length === 2)
        [...clicked.host.querySelectorAll<HTMLElement>('.rcg-cell')]
          .pop()!
          .click();
    });
    await clicked.done();
    await until(clicked.verdict);
    expect(clicked.mounts[2]).toBe('three/base');
    expect(clicked.reports).toEqual(plain.reports);
    expect([...clicked.mounts].sort()).toEqual(
      [...plain.mounts, 'three/unbreakable'].sort(),
    );
  });
});

describe('reach', () => {
  test('text that is only in a hidden element does not count as reached', async () => {
    const report = await runGallery(
      [
        defineCase(
          ({ label }: { label: string }) => <div hidden>{label}</div>,
          {
            base: { label: 'Save' },
            text: ['label'],
            id: 'hidden',
          },
        ),
      ],
      { conditions: ['pseudo'], quietMs: 5 },
    );
    expect(report.cells.map((c) => c.status)).toEqual([
      'unreached',
      'unreached',
    ]);
  });

  test('img-404 is unreached when a valid srcset wins over the broken src', async () => {
    const pixel =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
      );
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kngAAAABJRU5ErkJggg==';
    const report = await runGallery(
      [
        defineCase(
          ({ src }: { src: string }) => (
            <img srcSet={`${png} 1x`} src={src} alt="picture" />
          ),
          {
            base: { src: pixel },
            images: ['src'],
            id: 'srcset',
          },
        ),
      ],
      { conditions: ['img-404'], quietMs: 5 },
    );
    const cell = report.cells[1]!;
    expect(cell.status).toBe('unreached');
    expect(cell.unreached[0]).toMatch(/srcset/);
  });

  test('huge-data keeps resource URLs valid and makes only ids unique', async () => {
    const uri =
      'data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
      );
    const Rows = ({
      rows,
    }: {
      rows: { id: number; href: string; src: string; label: string }[];
    }) => (
      <div>
        {rows[0]!.label}
        <img width={20} height={20} src={rows[0]!.src} alt="Thumbnail" />
      </div>
    );
    const c = defineCase(Rows, {
      base: { rows: [{ id: 1, href: '/items/1', src: uri, label: 'Mug' }] },
      data: ['rows'],
    });
    const rows = planCell(c, 'huge-data', 's').props.rows as {
      id: number;
      href: string;
      src: string;
    }[];
    expect(rows[0]).toMatchObject({ href: '/items/1', src: uri });
    expect(new Set(rows.map((r) => r.id)).size).toBe(500);
    const report = await runGallery([c], {
      conditions: ['huge-data'],
      quietMs: 5,
    });
    expect(report.ok, formatGallery(report)).toBe(true);
  });

  test('a script-shortened label inside data-chaos-allow="truncated" is allowed', async () => {
    const report = await runGallery(
      [
        defineCase(
          ({ label }: { label: string }) => (
            <div data-chaos-allow="truncated">{`${label.slice(0, 9)}…`}</div>
          ),
          {
            base: { label: 'Large Long Labels' },
            text: ['label'],
            id: 'optout',
          },
        ),
      ],
      once,
    );
    expect(report.cells[0]!.findings).toEqual([]);
  });
});

describe('fingerprints', () => {
  test('a different crash than base is not hidden as "as in base"', async () => {
    const report = await runGallery(
      [
        defineCase(
          ({ label }: { label: string }) => {
            throw new Error(
              label === 'base' ? 'db connection failed' : 'missing user field',
            );
          },
          { base: { label: 'base' }, text: ['label'], id: 'errors' },
        ),
      ],
      { conditions: ['pseudo'], quietMs: 5 },
    );
    expect(status(report)).toEqual([
      ['base', 'broken', [['crash', false]]],
      ['pseudo', 'broken', [['crash', false]]],
    ]);
    expect(report.findings).toHaveLength(2);
  });
});

describe('detectors', () => {
  test('decorative overflow inside an ellipsis box is not a truncation', () => {
    expect(
      layout(
        '<div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;position:relative">A<span style="position:absolute;left:200px;width:6px;height:4px;background:blue"></span></div>',
      ),
    ).toEqual([]);
  });

  test('an unrelated aria-describedby does not excuse a truncation', () => {
    expect(
      layout(
        '<div aria-describedby="help" style="width:20px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Some very important information</div><div id="help">Required</div>',
      ).map(([kind]) => kind),
    ).toEqual(['truncated']);
  });

  test('a description that holds the full text does excuse it', () => {
    expect(
      layout(
        '<div aria-describedby="full" style="width:20px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Some very important information</div><div id="full" hidden>Some very important information</div>',
      ),
    ).toEqual([]);
  });

  test('clipping under transform: scale(.5) is found', () => {
    expect(
      layout(
        `<div style="width:100px;overflow:hidden;white-space:nowrap;transform-origin:0 0;transform:scale(.5)">${'X'.repeat(13)}</div>`,
      ).map(([kind]) => kind),
    ).toEqual(['clipped']);
  });

  test('clipping under zoom: .5 is found', () => {
    expect(
      layout(
        `<div style="width:100px;overflow:hidden;white-space:nowrap;zoom:.5">${'X'.repeat(13)}</div>`,
      ).map(([kind]) => kind),
    ).toEqual(['clipped']);
  });

  test('an opaque positioned tooltip over its trigger is not an overlap', () => {
    expect(
      layout(
        '<div style="position:relative"><span>Background content</span><div role="tooltip" style="position:absolute;top:0;left:0;background:white">Opaque tooltip</div></div>',
      ),
    ).toEqual([]);
  });

  test('text colliding inside a tooltip is still an overlap', () => {
    expect(
      layout(
        '<div role="tooltip" style="position:relative;background:white"><span>Saved to your bag</span><span style="position:absolute;left:0;top:0">Undo</span></div>',
      ).map(([kind]) => kind),
    ).toEqual(['overlap']);
  });

  test('two SVG labels drawn at the same spot overlap', () => {
    expect(
      layout(
        '<svg viewBox="0 0 320 80" width="320" height="80"><text x="0" y="20">Text on top of</text><text x="0" y="20">entirely different text</text></svg>',
      ).map(([kind]) => kind),
    ).toEqual(['overlap']);
  });
});

describe('conditions that cannot be checked', () => {
  test('numeric rows: text conditions are n/a and an ignored data slot is unreached', async () => {
    const report = await runGallery(
      [
        defineCase(
          (_: { rows: number[] }) => <section>Never uses rows</section>,
          {
            base: { rows: [1, 2] },
            data: ['rows'],
            id: 'numbers',
          },
        ),
      ],
      { conditions: ['huge-data', 'long-text'], quietMs: 5 },
    );
    expect(report.cells.map((c) => [c.condition, c.status])).toEqual([
      ['base', 'unreached'],
      ['huge-data', 'unreached'],
      ['long-text', 'n/a'],
    ]);
  });

  test('font-200 names the text that did not grow, compared run by run', async () => {
    function Mixed() {
      return (
        <section>
          <div style={{ fontSize: 24 }}>fixed</div>
          <div style={{ fontSize: '1em' }}>inherits</div>
        </section>
      );
    }
    const report = await runGallery([defineCase(Mixed, { base: {} })], {
      conditions: ['font-200'],
      quietMs: 5,
    });
    expect(report.cells[1]!.unreached).toEqual([
      expect.stringMatching(
        /^1 of 2 pieces of text did not grow: “fixed” stayed 24px/,
      ),
    ]);
  });
});

describe('round 2', () => {
  test('a healthy relative image URL is reached, though currentSrc is absolute', async () => {
    const report = await runGallery(
      [
        defineCase(({ src }: { src: string }) => <img alt="" src={src} />, {
          base: { src: '/__ok.svg' },
          images: ['src'],
          id: 'relative',
        }),
      ],
      { ...once, timeoutMs: 2000 },
    );
    expect(report.ok, formatGallery(report)).toBe(true);
  });

  test('a failing srcset candidate with an onError fallback never tried the slot URL', async () => {
    const wrong = 'data:image/png;base64,bm90LWEtcG5n';
    function Picture({ src }: { src: string }) {
      const [failed, setFailed] = useState(false);
      return failed ? (
        <span>Fallback</span>
      ) : (
        <img
          src={src}
          srcSet={`${wrong} 1x`}
          alt=""
          onError={() => setFailed(true)}
        />
      );
    }
    const report = await runGallery(
      [
        defineCase(Picture, {
          base: { src: new URL('/__ok.svg', document.baseURI).href },
          images: ['src'],
          id: 'responsive',
        }),
      ],
      { conditions: ['img-404'], quietMs: 5 },
    );
    expect(report.ok).toBe(false);
    expect(report.cells.map((c) => c.status)).toEqual([
      'unreached',
      'unreached',
    ]);
    for (const cell of report.cells)
      expect(cell.unreached[0]).toMatch(/picked another source/);
  });

  test('an image inserted on the frame after the DOM looked idle is waited for', async () => {
    let n = 0;
    function Late() {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        let frames = 0;
        let id = 0;
        const next = () => {
          if (++frames < 3) {
            id = requestAnimationFrame(next);
            return;
          }
          const img = document.createElement('img');
          img.width = 30;
          img.height = 30;
          img.alt = '';
          img.src = `/__slow/late.png?frame${++n}`;
          ref.current?.appendChild(img);
        };
        id = requestAnimationFrame(next);
        return () => cancelAnimationFrame(id);
      }, []);
      return <div ref={ref} />;
    }
    for (let i = 0; i < 4; i++) {
      const report = await runGallery(
        [defineCase(Late, { base: {}, id: 'late' })],
        {
          conditions: ['base'],
          quietMs: 0,
          timeoutMs: 100,
        },
      );
      expect(report.cells[0]!.status).toBe('unreached');
      expect(report.cells[0]!.unreached[0]).toMatch(
        /1 image was still loading/,
      );
    }
  });

  test('in the live grid, aria-describedby resolves inside the cell, not a neighbour with the same id', async () => {
    function Label({ label }: { label: string }) {
      return (
        <div>
          <div
            aria-describedby="full-label"
            style={{
              width: 50,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </div>
          <div id="full-label" hidden>
            {label}
          </div>
        </div>
      );
    }
    const cases = [
      defineCase(Label, {
        base: { label: 'Save' },
        text: ['label'],
        id: 'described',
      }),
    ];
    const ci = await runGallery(cases, {
      conditions: ['long-text'],
      quietMs: 5,
    });
    expect(ci.ok, formatGallery(ci)).toBe(true);
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    let done!: (r: GalleryReport) => void;
    const ready = new Promise<GalleryReport>((r) => (done = r));
    root.render(
      <Gallery
        cases={cases}
        conditions={['long-text']}
        quietMs={5}
        replayLinks={false}
        onReport={done}
      />,
    );
    const live = await ready;
    root.unmount();
    host.remove();
    expect(live.ok, formatGallery(live)).toBe(true);
  });
});
