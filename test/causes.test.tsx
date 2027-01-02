// @vitest-environment jsdom
// The printed reports say each cause once: what it covers, what happened and what to do.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Chaos, SteadyState } from '../src';
import {
  formatBadResponses,
  formatBlastRadius,
  runBadResponses,
  runBlastRadius,
  runRecovery,
  type ServeResponse,
} from '../src/experiment';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const options = { mount: (app: ReactElement) => render(app), quietMs: 20 };

/** A part of the page, and what can crash in it. */
const Part = ({ id, sites = [id] }: { id: string; sites?: string[] }) => (
  <SteadyState id={id}>
    {sites.map((site) => (
      <Chaos key={site} id={site}>
        {site}
      </Chaos>
    ))}
  </SteadyState>
);
const parts = (...ids: string[]) => ids.map((id) => <Part key={id} id={id} />);

const Boundary = ({
  children,
  retry,
}: {
  children: ReactNode;
  retry?: string;
}) => (
  <ErrorBoundary
    fallbackRender={({ resetErrorBoundary }) => (
      <button onClick={resetErrorBoundary}>{retry ?? 'Report this'}</button>
    )}
  >
    {children}
  </ErrorBoundary>
);

const print = async (app: ReactElement) => {
  const report = await runBlastRadius(app, options);
  return { report, text: formatBlastRadius(report) };
};
/** What is printed under the table. */
const causes = (text: string) =>
  text.split(/\n(?:Violations|Findings):\n/)[1]?.split('\n');

const noBoundary = (crashes: string, replay: string) => [
  `  ✗ the whole page (escaped), when any of these crashes: ${crashes}`,
  '    No error boundary caught it, so the whole page went down.',
  '    Put one around each part that can fail alone, and one around parts that are no use apart: https://reactchaos.dev/docs/error-boundaries',
  `    replay: ${replay}`,
];
const together =
  '    If one error boundary holds what crashed and all of these, give each part its own. If your app removes or disables them together, change that. Parts that are no use apart can say so with requires.';

describe('formatBlastRadius', () => {
  test('a page with no error boundary has one cause, also with twenty parts', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `part-${i + 1}`);
    const { report, text } = await print(<>{parts(...ids)}</>);
    expect(report.violations).toHaveLength(20 * 19);
    expect(causes(text)).toEqual(
      noBoundary(
        ids.join(', '),
        ids.map((id) => `?chaos-fault=${id}`).join('  '),
      ),
    );
    expect(text.split('\n').length).toBeLessThan(33);
  });

  test('one boundary around the content leaves two', async () => {
    const { report, text } = await print(
      <>
        <Part id="menu" />
        <Boundary>{parts('search', 'loans', 'events')}</Boundary>
        <Part id="footer" />
      </>,
    );
    expect(report.violations).toHaveLength(2 * 4 + 3 * 2);
    expect(causes(text)).toEqual([
      ...noBoundary('menu, footer', '?chaos-fault=menu  ?chaos-fault=footer'),
      '  ✗ search, loans, events (spread), when any of these crashes: search, loans, events',
      '    All of these parts went down each time, not only the one that crashed.',
      together,
      '    replay: ?chaos-fault=search  ?chaos-fault=loans  ?chaos-fault=events',
    ]);
  });

  test('crashes that escaped are named, also when they broke no hypothesis', async () => {
    const { report, text } = await print(
      <SteadyState id="page">
        <Chaos id="title">title</Chaos>
        {parts('menu')}
      </SteadyState>,
    );
    expect(report.violations).toEqual([]);
    expect(causes(text)).toEqual(
      noBoundary('title, menu', '?chaos-fault=title  ?chaos-fault=menu'),
    );
  });

  test('a single crash that escaped is told the same way, whatever it took with it', async () => {
    const pages = [
      // Nothing else.
      <Part id="menu" />,
      // One part.
      <>
        <Part id="menu" />
        <SteadyState id="footer" />
      </>,
      // One that was allowed to go.
      <>
        <Part id="menu" />
        <SteadyState id="footer" requires={['menu']} />
      </>,
    ];
    for (const page of pages) {
      const { text } = await print(page);
      expect(causes(text)).toEqual([
        '  ✗ the whole page (escaped), when this crashes: menu',
        ...noBoundary('', '?chaos-fault=menu').slice(1),
      ]);
    }
  });

  test('a finding that stands alone prints as in 2.6', async () => {
    // Two parts in one boundary: each crash took one part, and each part fell once.
    const { text } = await print(
      <>
        <Boundary>
          <Part id="bag" />
          <Part id="tips" />
        </Boundary>
      </>,
    );
    expect(causes(text)).toEqual([
      '  ✗ bag → tips (spread): "tips" went down although "bag" is outside it.',
      '    replay: ?chaos-fault=bag',
      '  ✗ tips → bag (spread): "bag" went down although "tips" is outside it.',
      '    replay: ?chaos-fault=tips',
    ]);
  });

  test('a boundary inside another is a cause of its own', async () => {
    const { text } = await print(
      <Boundary>
        {parts('a', 'b')}
        <Boundary>{parts('c', 'd', 'e')}</Boundary>
      </Boundary>,
    );
    expect(causes(text)!.filter((line) => line.includes('✗'))).toEqual([
      '  ✗ a, b, c, d, e (spread), when any of these crashes: a, b',
      '  ✗ c, d, e (spread), when any of these crashes: c, d, e',
    ]);
  });

  test('several crashes in one part that do the same are one cause', async () => {
    const { text } = await print(
      <>
        <Boundary>
          <Part id="menu" sites={['logo', 'links', 'sign in']} />
          <SteadyState id="search" />
        </Boundary>
        <Boundary>
          <Part id="card" sites={['number', 'expiry']} />
        </Boundary>
        <SteadyState id="pay" requires={['card']} />
      </>,
    );
    expect(causes(text)).toEqual([
      '  ✗ search (spread), when any of these crashes: logo, links, sign in',
      '    "search" went down each time, although the crash was outside it.',
      together,
      '    replay: ?chaos-fault=logo  ?chaos-fault=links  ?chaos-fault=sign%20in',
      '  ✗ pay (half-alive), when any of these crashes: number, expiry',
      '    "pay" stayed up while "card", which it requires, was down.',
      '    Put one error boundary around them together, or disable what stayed up meanwhile, and say so with available.',
      '    replay: ?chaos-fault=number  ?chaos-fault=expiry',
    ]);
  });

  test('parts that outlive what they require are told together only if each crash leaves them all', async () => {
    const without = (...sites: string[]) => (
      <>
        <Boundary>
          <Part id="card" sites={sites} />
        </Boundary>
        <SteadyState id="pay" requires={['card']} />
        <SteadyState id="total" requires={['card']} />
      </>
    );
    const { text } = await print(without('number', 'expiry'));
    expect(causes(text)!.slice(0, 2)).toEqual([
      '  ✗ pay, total (half-alive), when any of these crashes: number, expiry',
      '    Each stayed up while "card", which it requires, was down.',
    ]);
    // Here the other boundary takes "total" along, when that one crashes.
    const other = await print(
      <>
        <Boundary>
          <Part id="card" sites={['number']} />
        </Boundary>
        <Boundary>
          <Part id="offers" />
          <SteadyState id="total" requires={['card', 'offers']} />
        </Boundary>
        <SteadyState id="pay" requires={['card']} />
        <SteadyState id="help" requires={['offers']} />
      </>,
    );
    expect(causes(other.text)!.filter((line) => line.includes('✗'))).toEqual([
      '  ✗ total, pay (half-alive), when this crashes: number',
      '  ✗ offers → help (half-alive): "help" stayed up while "offers", which it requires, was down.',
    ]);
  });

  test('parts that the app disables together are not said to share a boundary', async () => {
    function Page() {
      const [works, setWorks] = useState(true);
      return (
        <>
          <ErrorBoundary fallback={null} onError={() => setWorks(false)}>
            <Part id="map" />
          </ErrorBoundary>
          <SteadyState id="route" available={works} />
          <SteadyState id="share" available={works} />
        </>
      );
    }
    const { text } = await print(<Page />);
    expect(causes(text)).toEqual([
      '  ✗ route, share (spread), when this crashes: map',
      '    All of these parts went down, although "map" is outside them.',
      together,
      '    replay: ?chaos-fault=map',
    ]);
  });

  test('a part that was down before one of the crashes is not said to have gone with it', async () => {
    let mounts = 0;
    const Late = () => <SteadyState id="late" available={mounts !== 2} />;
    const report = await runBlastRadius(
      <Boundary>
        {parts('a', 'b')}
        <Late />
      </Boundary>,
      {
        ...options,
        mount: (app) => {
          mounts++;
          return render(app);
        },
      },
    );
    expect(report.rows.map(({ regions }) => regions)).toEqual(
      Array(2).fill({ a: 'down', b: 'down', late: 'down' }),
    );
    expect(causes(formatBlastRadius(report))).toEqual([
      '  ✗ a → b (spread): "b" went down although "a" is outside it.',
      '    replay: ?chaos-fault=a',
      '  ✗ a, late (spread), when this crashes: b',
      '    All of these parts went down, although "b" is outside them.',
      together,
      '    replay: ?chaos-fault=b',
    ]);
  });
});

describe('formatBlastRadius, of runRecovery', () => {
  const recover = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  const ids = ['a', 'b', 'c'];
  const spread = [
    '  ✗ a, b, c (spread), when any of these crashes: a, b, c',
    '    All of these parts went down each time, not only the one that crashed.',
    together,
    '    replay: ?chaos-fault=a  ?chaos-fault=b  ?chaos-fault=c',
  ];

  test('what did not come back is apart from what fell, and its link shows the crash only', async () => {
    const back = await runRecovery(
      <Boundary retry="Try again">{parts(...ids)}</Boundary>,
      { ...options, recover },
    );
    expect(causes(formatBlastRadius(back))).toEqual(spread);
    const gone = await runRecovery(<Boundary>{parts(...ids)}</Boundary>, {
      ...options,
      recover,
    });
    expect(causes(formatBlastRadius(gone))).toEqual([
      ...spread,
      '  ✗ a, b, c (stuck), when any of these crashes: a, b, c',
      '    Each went down, and did not come back.',
      '    Trying again has to bring every part back. If nothing has to come back after these crashes, list them in except.',
      '    the crash, not the way back: ?chaos-fault=a  ?chaos-fault=b  ?chaos-fault=c',
    ]);
  });

  test('parts that were lost while recovering are not said to have gone with the crash', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <ErrorBoundary
            onReset={() => setOpen(false)}
            fallbackRender={({ resetErrorBoundary }) => (
              <button onClick={resetErrorBoundary}>Try again</button>
            )}
          >
            <Part id="a" />
          </ErrorBoundary>
          {open && (
            <>
              <SteadyState id="b" />
              <SteadyState id="c" />
            </>
          )}
        </>
      );
    }
    const report = await runRecovery(<Page />, { ...options, recover });
    expect(causes(formatBlastRadius(report))!.slice(0, 2)).toEqual([
      '  ✗ b, c (stuck), when this crashes: a',
      '    Each survived the crash, but was lost while recovering.',
    ]);
  });
});

describe('formatBadResponses', () => {
  const ids = ['profile', 'orders', 'offers', 'letters'];
  let answer: () => unknown;
  /** Parts that show one answer, and how each shows a bad one. */
  function Account({
    show,
  }: {
    show: (id: string, data: unknown) => ReactNode;
  }) {
    const [data, setData] = useState<{ it: unknown }>();
    useEffect(() => {
      const timer = setTimeout(() => setData({ it: answer() }), 5);
      return () => clearTimeout(timer);
    }, []);
    return data ? ids.map((id) => show(id, data.it)) : <p>Loading</p>;
  }
  const good = () => 'good';
  const sends =
    (data: unknown): ServeResponse =>
    (served) => {
      answer = () => served(data);
    };
  const print = async (
    show: (id: string, data: unknown) => ReactNode,
    responses: Record<string, ServeResponse>,
  ) => {
    answer = good;
    const report = await runBadResponses(
      <Boundary>
        <Account show={show} />
      </Boundary>,
      {
        ...options,
        ready: () => screen.findByText('profile'),
        responses,
        reset: () => {
          answer = good;
        },
      },
    );
    return { report, text: formatBadResponses(report) };
  };
  const part = (id: string, content: ReactNode) => (
    <SteadyState key={id} id={id}>
      {content}
    </SteadyState>
  );

  test('parts that one response takes away are one finding', async () => {
    const { report, text } = await print(
      (id, data) => {
        if (!data) throw new Error('no data');
        return part(id, <p>{id}</p>);
      },
      { 'it is null': sends(null), 'it is empty': sends('') },
    );
    expect(report.findings).toHaveLength(8);
    expect(causes(text)).toEqual([
      '  ✗ profile, orders, offers, letters (gone), when: it is null, it is empty',
      '    Each is gone from the page. If a fallback rightly stands in its place, of an error boundary or of a <Suspense> that waits, list it in mayFall. If nothing does, as with {data && <SteadyState>}, say there what is wrong, inside the <SteadyState>. If one of them failed and the others went with it, give it an error boundary of its own.',
    ]);
  });

  test('parts that broke in another way are not, and each response is told whole', async () => {
    const { text } = await print(
      (id, data) => {
        if (id === 'orders' && !data) return null;
        const blank = id === 'letters' ? data === null : !data;
        return part(id, blank ? null : <p>{id}</p>);
      },
      { 'it is null': sends(null), 'it is empty': sends('') },
    );
    const blank =
      'is on the page with nothing to see in it. Say there what is wrong. If it is a skeleton that waits, give it aria-busy="true".';
    expect(causes(text)).toEqual([
      '  ✗ profile, offers, letters (blank), when: it is null',
      `    Each ${blank}`,
      '  ✗ orders (gone), when: it is null, it is empty',
      '    "orders" is gone from the page. If a fallback rightly stands in its place, of an error boundary or of a <Suspense> that waits, list it in mayFall. If nothing does, as with {data && <SteadyState>}, say there what is wrong, inside the <SteadyState>.',
      '  ✗ the whole page (empty), when: it is null',
      '    There is nothing left on the whole page.',
      '  ✗ profile, offers (blank), when: it is empty',
      `    Each ${blank}`,
    ]);
  });
});
