import { cleanup, render, screen } from '@testing-library/react';
import {
  lazy,
  StrictMode,
  Suspense,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  Chaos,
  ChaosError,
  ChaosProvider,
  formatBlastRadius,
  runBlastRadius,
  SteadyState,
  useChaos,
  withChaos,
  type BlastRadiusOptions,
} from '../src';

// React logs every error a boundary catches; keep the test output readable.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Mounts into a fresh react-dom root, as the Chaos Lab does in a browser. */
const mount: BlastRadiusOptions['mount'] = (element) => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  root.render(element);
  return () => {
    root.unmount();
    container.remove();
  };
};

const sweep = (app: ReactElement, options: Partial<BlastRadiusOptions> = {}) =>
  runBlastRadius(app, { mount, quietMs: 20, ...options });

function Boundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={<p>fallback</p>}>{children}</ErrorBoundary>;
}

/** Dail's checkout: card input and Pay button live and die together. */
function Shop({ bug }: { bug?: 'oversized' | 'half-form' | 'bare-header' }) {
  const recommendations = (
    <SteadyState id="recommendations">
      <Chaos id="recommendations">recommended</Chaos>
    </SteadyState>
  );
  const card = (
    <SteadyState id="card">
      <Chaos id="card-input">card</Chaos>
    </SteadyState>
  );
  const pay = <SteadyState id="pay" requires={['card']} />;
  const header = (
    <SteadyState id="header">
      <Chaos id="header">header</Chaos>
    </SteadyState>
  );
  return (
    <>
      {bug === 'bare-header' ? header : <Boundary>{header}</Boundary>}
      {bug === 'oversized' ? (
        // One boundary around two features: a recommendations crash takes the checkout with it.
        <Boundary>
          {recommendations}
          <SteadyState id="checkout">
            {card}
            {pay}
          </SteadyState>
        </Boundary>
      ) : (
        <>
          <Boundary>{recommendations}</Boundary>
          <SteadyState id="checkout">
            {bug === 'half-form' ? (
              // A boundary around the card input alone leaves Pay on screen.
              <>
                <Boundary>{card}</Boundary>
                {pay}
              </>
            ) : (
              <Boundary>
                {card}
                {pay}
              </Boundary>
            )}
          </SteadyState>
        </>
      )}
    </>
  );
}

function rowOf(
  report: Awaited<ReturnType<typeof runBlastRadius>>,
  fault: string,
) {
  const row = report.rows.find((r) => r.fault === fault);
  if (!row) throw new Error(`no row for ${fault}`);
  return row;
}

describe('runBlastRadius', () => {
  test('discovers sites and regions in tree order and passes a well-bounded page', async () => {
    const report = await sweep(<Shop />);
    expect(report.sites).toEqual(['header', 'recommendations', 'card-input']);
    expect(report.regions).toEqual([
      { id: 'header', requires: [] },
      { id: 'recommendations', requires: [] },
      { id: 'checkout', requires: [] },
      { id: 'card', requires: [] },
      { id: 'pay', requires: ['card'] },
    ]);
    expect(report.problems).toEqual([]);
    expect(report.violations).toEqual([]);
    expect(report.ok).toBe(true);
    expect(rowOf(report, 'recommendations')).toEqual({
      fault: 'recommendations',
      outcome: 'contained',
      regions: {
        header: 'up',
        recommendations: 'down',
        checkout: 'up',
        card: 'up',
        pay: 'up',
      },
      escaped: false,
      violations: [],
      replay: '?chaos-fault=recommendations',
    });
    // Card and Pay fall together; the checkout around them stays.
    expect(rowOf(report, 'card-input').regions).toMatchObject({
      checkout: 'up',
      card: 'down',
      pay: 'down',
    });
  });

  test('reports an oversized boundary as spread', async () => {
    const report = await sweep(<Shop bug="oversized" />);
    expect(report.ok).toBe(false);
    expect(
      rowOf(report, 'recommendations').violations.map((v) => [
        v.region,
        v.kind,
      ]),
    ).toEqual([['checkout', 'spread']]);
    // card and pay went down inside checkout, which carries the blame.
    expect(rowOf(report, 'recommendations').regions).toMatchObject({
      card: 'down',
      pay: 'down',
    });
  });

  test('reports a half-working form as half-alive', async () => {
    const report = await sweep(<Shop bug="half-form" />);
    const row = rowOf(report, 'card-input');
    expect(row.outcome).toBe('violated');
    expect(row.violations).toEqual([
      {
        fault: 'card-input',
        region: 'pay',
        kind: 'half-alive',
        message: '"pay" stayed up while "card", which it requires, was down.',
      },
    ]);
  });

  test('a fault no boundary catches escapes and takes every region down', async () => {
    const report = await sweep(<Shop bug="bare-header" />);
    const row = rowOf(report, 'header');
    expect(row.escaped).toBe(true);
    expect(Object.values(row.regions)).toEqual(Array(5).fill('down'));
    expect(row.violations.map((v) => v.region)).toEqual([
      'recommendations',
      'checkout',
    ]);
  });

  test('a fault that never fires is unreached, never a pass', async () => {
    function Page({ showPromo }: { showPromo: boolean }) {
      return (
        <SteadyState id="page">
          <Boundary>
            <Chaos id="hero">hero</Chaos>
          </Boundary>
          {showPromo && <Chaos id="promo">promo</Chaos>}
          <Chaos id="off" enabled={false}>
            off
          </Chaos>
        </SteadyState>
      );
    }
    const report = await sweep(<Page showPromo={false} />, {
      faults: ['promo', 'off'],
    });
    expect(report.sites).toEqual(['hero']);
    expect(report.rows.map((r) => [r.fault, r.outcome])).toEqual([
      ['hero', 'contained'],
      ['promo', 'unreached'],
      ['off', 'unreached'],
    ]);
    expect(report.summary).toEqual({
      faults: 3,
      contained: 1,
      violated: 0,
      unreached: 2,
    });
    expect(report.ok).toBe(false);
    expect(formatBlastRadius(report)).toContain('? unreached');
  });

  test('nested sites: a region inside a site may fall with it, one outside may not', async () => {
    function Page() {
      return (
        <>
          <Boundary>
            <Chaos id="outer">
              <SteadyState id="inner-region">
                <Boundary>
                  <Chaos id="inner">inner</Chaos>
                </Boundary>
              </SteadyState>
            </Chaos>
          </Boundary>
          <SteadyState id="sibling">sibling</SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />);
    expect(report.sites).toEqual(['outer', 'inner']);
    expect(rowOf(report, 'outer')).toMatchObject({
      outcome: 'contained',
      regions: { 'inner-region': 'down', sibling: 'up' },
    });
    expect(rowOf(report, 'inner')).toMatchObject({
      outcome: 'contained',
      regions: { 'inner-region': 'up', sibling: 'up' },
    });
    expect(report.ok).toBe(true);
  });

  test('withChaos and useChaos sites are discovered; a region may share its site id', async () => {
    const Avatar = withChaos(() => <SteadyState id="avatar-img" />, {
      id: 'avatar',
    });
    function Cart() {
      useChaos({ id: 'cart' });
      return <SteadyState id="cart">items</SteadyState>;
    }
    const report = await sweep(
      <>
        <Boundary>
          <Avatar />
        </Boundary>
        <Boundary>
          <Cart />
        </Boundary>
      </>,
    );
    expect(report.sites).toEqual(['avatar', 'cart']);
    expect(report.regions.map((r) => r.id)).toEqual(['avatar-img', 'cart']);
    expect(report.ok).toBe(true);
  });

  test('StrictMode inside the app gives the same report', async () => {
    const plain = await sweep(<Shop bug="half-form" />);
    const strict = await sweep(
      <StrictMode>
        <Shop bug="half-form" />
      </StrictMode>,
    );
    expect(strict).toEqual(plain);
  });

  test('Suspense: sites and regions that load later are found once they settle', async () => {
    const Reviews = lazy(
      () =>
        new Promise<{ default: () => ReactElement }>((resolve) =>
          setTimeout(
            () =>
              resolve({
                default: () => (
                  <SteadyState id="reviews">
                    <Chaos id="reviews">5 stars</Chaos>
                  </SteadyState>
                ),
              }),
            30,
          ),
        ),
    );
    const report = await sweep(
      <>
        <SteadyState id="product">product</SteadyState>
        <Boundary>
          <Suspense fallback={<p>loading</p>}>
            <Reviews />
          </Suspense>
        </Boundary>
      </>,
      // React holds a Suspense fallback on screen for up to 300ms (500 in 18).
      { quietMs: 600 },
    );
    expect(report.sites).toEqual(['reviews']);
    expect(rowOf(report, 'reviews')).toMatchObject({
      outcome: 'contained',
      regions: { product: 'up', reviews: 'down' },
    });
  });

  test("the experiment overrides the app's own provider, seed and probability", async () => {
    const report = await sweep(
      <ChaosProvider enabled={false} probability={0}>
        <Shop />
      </ChaosProvider>,
    );
    expect(report.sites).toEqual(['header', 'recommendations', 'card-input']);
    expect(rowOf(report, 'recommendations').outcome).toBe('contained');
  });

  test('works with React Testing Library as the mount', async () => {
    const report = await runBlastRadius(<Shop bug="half-form" />, {
      mount: (element) => render(element),
      quietMs: 20,
    });
    expect(report.violations.map((v) => [v.fault, v.region])).toEqual([
      ['card-input', 'pay'],
    ]);
  });

  // A slow render can make the first poll fire late, after the commit but
  // before React flushes effects. That poll must not count as quiet.
  test('a slow first render is not mistaken for a settled app', async () => {
    function Slow({ children }: { children: ReactNode }) {
      const until = Date.now() + 120;
      while (Date.now() < until) {
        // block, like a cold JIT on a slow CI machine
      }
      return <>{children}</>;
    }
    const report = await sweep(
      <Slow>
        <Shop />
      </Slow>,
    );
    expect(report.problems).toEqual([]);
    expect(report.regions).toHaveLength(5);
    expect(report.ok).toBe(true);
  });

  test('an app that never settles is a problem, not a pass', async () => {
    function Flicker() {
      const [on, setOn] = useState(true);
      useEffect(() => {
        const timer = setInterval(() => setOn((value) => !value), 5);
        return () => clearInterval(timer);
      }, []);
      return on ? <SteadyState id="flicker" /> : null;
    }
    const report = await sweep(
      <Boundary>
        <Chaos id="a">
          <SteadyState id="a" />
          <Flicker />
        </Chaos>
      </Boundary>,
      { timeoutMs: 100 },
    );
    expect(report.problems).toContain(
      'The app was still changing after 100 ms with no faults; raise timeoutMs.',
    );
    expect(report.ok).toBe(false);
  });

  test('a custom settle replaces the quiet wait', async () => {
    const settle = vi.fn(() => new Promise<void>((r) => setTimeout(r, 5)));
    const report = await sweep(<Shop />, { settle });
    expect(settle).toHaveBeenCalledTimes(1 + report.rows.length);
    expect(report.sites).toHaveLength(3);
  });

  test('onRow reports each row as it finishes', async () => {
    const seen: string[] = [];
    const report = await sweep(<Shop />, {
      onRow: (row) => seen.push(row.fault),
    });
    expect(seen).toEqual(report.rows.map((r) => r.fault));
  });

  test('the report is plain data', async () => {
    const report = await sweep(<Shop bug="oversized" />);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  test('an empty experiment or an unknown requirement is a problem, not a pass', async () => {
    const empty = await sweep(<p>static</p>);
    expect(empty.ok).toBe(false);
    expect(empty.problems).toEqual([
      'No chaos sites rendered, so there was nothing to inject.',
      'No <SteadyState> regions rendered, so nothing was measured.',
    ]);
    const typo = await sweep(
      <Boundary>
        <Chaos id="a">
          <SteadyState id="b" requires={['nope']} />
        </Chaos>
      </Boundary>,
    );
    expect(typo.problems).toEqual([
      '"b" requires "nope", which is not a region that rendered.',
    ]);
    expect(typo.ok).toBe(false);
  });

  test('a crash with no faults is a problem', async () => {
    function Broken(): ReactElement {
      throw new Error('real bug');
    }
    const report = await sweep(
      <>
        <Chaos id="a">
          <SteadyState id="a" />
        </Chaos>
        <Broken />
      </>,
    );
    expect(report.problems).toEqual([
      'The app crashed with no faults injected: Error: real bug',
      'No chaos sites rendered, so there was nothing to inject.',
      'No <SteadyState> regions rendered, so nothing was measured.',
    ]);
    expect(report.ok).toBe(false);
  });
});

describe('formatBlastRadius', () => {
  test('prints the matrix and each violation with its replay', async () => {
    const report = await sweep(
      // An app-level boundary: a header crash blanks the page without escaping.
      <ErrorBoundary fallback={null}>
        <Shop bug="bare-header" />
      </ErrorBoundary>,
    );
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 2 of 3 faults contained, 1 violated, 0 unreached. NOT OK',
        '',
        'fault \\ region   header  recommendations  checkout  card  pay',
        'header           ○       ✗                ✗         ○     ○    ✗ violated',
        'recommendations  ●       ○                ●         ●     ●    ✓ contained',
        'card-input       ●       ●                ●         ○     ○    ✓ contained',
        '',
        '● up   ○ down, allowed   ✗ hypothesis broken   · fault never fired',
        '',
        'Violations:',
        '  ✗ header → recommendations (spread): "recommendations" went down although "header" is outside it.',
        '    replay: ?chaos-fault=header',
        '  ✗ header → checkout (spread): "checkout" went down although "header" is outside it.',
        '    replay: ?chaos-fault=header',
      ].join('\n'),
    );
  });
});

describe('targeted faults on ChaosProvider', () => {
  test('fail exactly the listed ids, whatever their probability', () => {
    const caught: unknown[] = [];
    const B = ({ children }: { children: ReactNode }) => (
      <ErrorBoundary fallback={<p>fallback</p>} onError={(e) => caught.push(e)}>
        {children}
      </ErrorBoundary>
    );
    render(
      <ChaosProvider enabled seed="s" probability={1} faults={['b']}>
        <B>
          <Chaos id="a">a</Chaos>
        </B>
        <B>
          <Chaos id="b" probability={0}>
            b
          </Chaos>
        </B>
      </ChaosProvider>,
    );
    expect(screen.getByText('a')).toBeTruthy();
    expect(screen.queryByText('b')).toBeNull();
    expect(caught).toHaveLength(1);
    expect(caught[0]).toBeInstanceOf(ChaosError);
    expect(caught[0]).toMatchObject({
      id: 'b',
      targeted: true,
      probability: 1,
      message: '🐵 Chaos: "b" failed (targeted fault)',
    });
  });

  test('need chaos enabled, and [] fails nothing', () => {
    const { container } = render(
      <>
        <ChaosProvider faults={['x']}>
          <Chaos id="x">off</Chaos>
        </ChaosProvider>
        <ChaosProvider enabled probability={1} faults={[]}>
          <Chaos id="x">none</Chaos>
        </ChaosProvider>
      </>,
    );
    expect(container.textContent).toBe('offnone');
  });

  test('a nested provider inherits faults', () => {
    render(
      <ChaosProvider enabled faults={['x']}>
        <ChaosProvider seed="other">
          <Boundary>
            <Chaos id="x">content</Chaos>
          </Boundary>
        </ChaosProvider>
      </ChaosProvider>,
    );
    expect(screen.getByText('fallback')).toBeTruthy();
  });

  test('seeded errors are not targeted', () => {
    const error = new ChaosError('m', { seed: 's', id: 'i', probability: 1 });
    expect(error.targeted).toBe(false);
  });
});

describe('SteadyState outside an experiment', () => {
  test('renders its children and nothing else', () => {
    const { container } = render(
      <SteadyState id="x" requires={['y']}>
        <p>hi</p>
      </SteadyState>,
    );
    expect(container.innerHTML).toBe('<p>hi</p>');
  });
});
