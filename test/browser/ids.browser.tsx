// Issue #90: ids that a component makes up anew for each mount, and that look
// hand-written because they hold only letters, as 1 in 19 of Mantine's do.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  defineCase,
  formatGallery,
  Gallery,
  runGallery,
  type GalleryOptions,
  type GalleryReport,
} from '../../src/gallery';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const letters = () =>
  Array.from(
    { length: 9 },
    () => LETTERS[Math.floor(Math.random() * LETTERS.length)],
  ).join('');

const cut = { width: 60, overflow: 'hidden', whiteSpace: 'nowrap' } as const;
const font = { fontFamily: 'sans-serif', fontSize: '1em' };

let mounts = 0;
afterEach(() => {
  mounts = 0;
});
function useMounts() {
  useEffect(() => void mounts++, []);
}

/** A field whose note is cut off, whose hint is short, and whose parts are named after `id`. */
function Field({ id, hint }: { id: string; hint: string }) {
  useMounts();
  return (
    <div id={id} className="field" style={font}>
      <p id={`${id}-note`} className="part note" style={cut}>
        A note that does not fit
      </p>
      <p id={`${id}-hint`} className="part hint" style={cut}>
        {hint}
      </p>
    </div>
  );
}
const Random = ({ hint }: { hint: string }) => (
  <Field id={useState(() => `kiln-${letters()}`)[0]} hint={hint} />
);
const FromUseId = ({ hint }: { hint: string }) => (
  <Field id={useId()} hint={hint} />
);
/** As Mantine does: an id from useId without its marks, then a random one from an effect. */
const Stripped = ({ hint }: { hint: string }) => {
  const [n] = useState(letters);
  const first = useId().replace(/[:«»_]/g, '');
  const [id, set] = useState(`kiln-${first}`);
  useLayoutEffect(() => set(`kiln-${n}`), [n]);
  return <Field id={id} hint={hint} />;
};
const Written = ({ hint }: { hint: string }) => (
  <Field id="price" hint={hint} />
);

const run = (component: ComponentType<any>, options: GalleryOptions = {}) =>
  runGallery(
    [
      defineCase(component, {
        id: 'field',
        name: 'Field',
        base: { hint: 'ok' },
        text: ['hint'],
      }),
    ],
    { quietMs: 5, ...options },
  );
const cells = (report: GalleryReport) =>
  report.cells.filter((cell) => cell.status !== 'n/a').length;

describe('ids that are new at each mount', () => {
  test('two runs are the same, and the same as with useId', async () => {
    const reports = [
      await run(Random),
      await run(Random),
      await run(FromUseId),
      await run(Stripped),
    ];
    for (const report of reports) expect(report).toEqual(reports[0]);
    const [report] = reports as [GalleryReport];
    expect(formatGallery(report)).not.toContain('#');
    // The note is counted once. The hint is a fault of its own in other cells.
    const notes = report.cells.flatMap((c) =>
      c.findings.filter((f) => f.selector === 'p.part.note'),
    );
    expect(notes.length).toBe(cells(report));
    expect(notes.filter((f) => !f.inBase)).toHaveLength(1);
    expect(
      report.findings.some(
        (f) => f.selector === 'p.part.hint' && f.condition === 'long-text',
      ),
    ).toBe(true);
  });

  test('one that appears only under a condition, above a hand-written one', async () => {
    const Empty = ({ hint }: { hint: string }) => {
      const [id] = useState(letters);
      return hint ? (
        <p>{hint}</p>
      ) : (
        <div id={id} className="nothing">
          <p id="nothing-here" style={{ ...cut, ...font }}>
            There is nothing here yet
          </p>
          <p style={{ ...cut, ...font }}>Nor is there here</p>
        </div>
      );
    };
    const report = await run(Empty, { conditions: ['empty'] });
    expect(report.findings.map((f) => f.selector)).toEqual([
      'p#nothing-here',
      'div.nothing > p',
    ]);
  });
});

describe('hand-written ids', () => {
  test('are in the selector, and nothing is mounted for them', async () => {
    const report = await run(Written);
    expect(report.findings[0]!.selector).toBe('p#price-note');
    expect(report.findings.some((f) => f.selector === 'p#price-hint')).toBe(
      true,
    );
    expect(mounts).toBe(cells(report));
  });

  test('cost nothing where no finding would show one', async () => {
    let renders = 0;
    const Fine = () => {
      renders++;
      return (
        <main id="fine">
          <p style={{ ...cut, ...font }} className="note">
            A note that does not fit
          </p>
        </main>
      );
    };
    const report = await runGallery([defineCase(Fine, { base: {} })], {
      quietMs: 5,
    });
    expect(report.findings.map((f) => f.selector)).toEqual(['p.note']);
    expect(renders).toBe(cells(report));
  });

  test('are kept when they come late, also in the place of another one', async () => {
    const Late = ({ hint, first }: { hint: string; first: boolean }) => {
      const [here, come] = useState(false);
      useEffect(() => {
        const timer = setTimeout(come, 60, true);
        return () => clearTimeout(timer);
      }, []);
      if (here) return <Written hint={hint} />;
      return first ? <div id="loading">Loading</div> : null;
    };
    const report = await runGallery(
      [true, false].map((first) =>
        defineCase(Late, {
          id: `${first}`,
          name: 'Late',
          base: { hint: 'ok', first },
          text: ['hint'],
        }),
      ),
      { quietMs: 120, conditions: ['narrow'] },
    );
    expect(report.findings.map((f) => f.selector)).toEqual([
      'p#price-note',
      'p#price-note',
    ]);
  });

  test('are found beside images and what React moves to the head', async () => {
    const Head = ({ hint, id }: { hint: string; id?: string }) => {
      const [own] = useState(letters);
      return (
        <>
          <title>Prices</title>
          <style>{'.x { color: red }'}</style>
          <img src="/__ok.svg" alt="" width={20} height={20} />
          <Field id={id ?? own} hint={hint} />
        </>
      );
    };
    const before = document.title;
    const [random, written] = [
      await run(Head, { conditions: ['narrow'] }),
      await run((props: { hint: string }) => <Head {...props} id="price" />, {
        conditions: ['narrow'],
      }),
    ];
    document.title = before;
    expect(random.findings.map((f) => f.selector)).toEqual(['p.part.note']);
    expect(written.findings.map((f) => f.selector)).toEqual(['p#price-note']);
  });
});

describe('looking for made-up ids leaves no trace', () => {
  test('it runs no effect, mounts nothing and asks for no image', async () => {
    const seen: string[] = [];
    let effects = 0;
    const Dialog = ({ hint }: { hint: string }) => {
      useLayoutEffect(() => void effects++, []);
      return (
        <>
          <img src="/__ok.svg?once" alt="" onLoad={() => seen.push('image')} />
          <Random hint={hint} />
        </>
      );
    };
    const added: Node[] = [];
    const observer = new MutationObserver((records) =>
      records.forEach((r) => added.push(...r.addedNodes)),
    );
    const host = document.body.appendChild(document.createElement('div'));
    observer.observe(host, { childList: true });
    const report = await run(Dialog, { container: host });
    observer.disconnect();
    host.remove();
    expect(report.findings[0]!.selector).toBe('p.part.note');
    expect([mounts, effects, seen.length]).toEqual(
      Array(3).fill(cells(report)),
    );
    expect(added.filter((node) => node.nodeName === 'DIV')).toHaveLength(
      cells(report),
    );
  });

  const Throws = ({ hint }: { hint: string }) => {
    // Only in text: there is no snapshot for a server.
    useSyncExternalStore(
      () => () => {},
      () => 0,
    );
    return <Written hint={hint} />;
  };
  const Portal = ({ hint }: { hint: string }) => (
    <>
      {createPortal(<dialog open>Open</dialog>, document.body)}
      <Written hint={hint} />
    </>
  );
  const Logs = ({ hint }: { hint: string }) => {
    useLayoutEffect(() => {}, []); // React 18 logs that it does nothing here
    if (!document.querySelector('[data-chaos-cell] #price'))
      return <Written hint={hint} />;
    console.error('rendered again');
    return <Written hint={hint} />;
  };

  test.each([
    ['cannot be rendered to text', Throws],
    ['shows an open dialog in a portal', Portal],
    ['logs an error', Logs],
  ])('a component that %s', async (_, component) => {
    const plain = await run(Written);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: string[] = [];
    try {
      const report = await run(component, {
        onCell: (cell) => seen.push(cell.condition),
      });
      expect(report).toEqual(plain);
      expect(seen).toEqual(report.conditions);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  test('<Gallery> gives the same report', async () => {
    const cases = [
      defineCase(Random, { id: 'a', base: { hint: 'ok' }, text: ['hint'] }),
      defineCase(Written, { id: 'b', base: { hint: 'ok' }, text: ['hint'] }),
    ];
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
      const live = await new Promise<GalleryReport>((resolve) =>
        root.render(
          <Gallery
            cases={cases}
            quietMs={5}
            replayLinks={false}
            onReport={resolve}
          />,
        ),
      );
      const { findings } = await runGallery(cases, { quietMs: 5 });
      const brief = (all: typeof findings) =>
        all.map((f) => [f.case, f.condition, f.kind, f.selector]);
      expect(brief(live.findings)).toEqual(brief(findings));
    } finally {
      root.unmount();
      host.remove();
    }
  });
});
