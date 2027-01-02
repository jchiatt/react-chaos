import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import {
  Component,
  lazy,
  startTransition,
  StrictMode,
  Suspense,
  useEffect,
  useLayoutEffect,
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
  SteadyState,
  useChaos,
  withChaos,
} from '../src';
import {
  formatBlastRadius,
  runBlastRadius,
  type BlastRadiusOptions,
} from '../src/experiment';

// React logs every error a boundary catches; keep the test output readable.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Mounts into a fresh react-dom root, as the Chaos Lab does in a browser. */
const mountNow = (element: ReactElement) => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  root.render(element);
  return () => {
    root.unmount();
    container.remove();
  };
};

/**
 * The same, but waits until React has put the page up, which can take longer
 * on a slow machine than the short `quietMs` of these tests.
 */
const mount = (element: ReactElement) =>
  new Promise<() => void>((resolve) => {
    function Up() {
      useEffect(() => resolve(unmount), []);
      return null;
    }
    const unmount = mountNow(
      <>
        {element}
        <Up />
      </>,
    );
  });

const sweep = (app: ReactElement, options: Partial<BlastRadiusOptions> = {}) =>
  runBlastRadius(app, { mount, quietMs: 20, ...options });

/**
 * For a `settle` of the test's own. It waits for what is due to happen, not for
 * a time, which a slow machine can overrun.
 */
const until = (done: () => boolean) =>
  vi.waitUntil(done, { timeout: 4000, interval: 1 });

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

  test('a region that says it is unavailable counts as down', async () => {
    function DisabledCheckout() {
      const [cardWorks, setCardWorks] = useState(true);
      return (
        <>
          <ErrorBoundary
            fallback={<p>The card field did not load.</p>}
            onError={() => setCardWorks(false)}
          >
            <SteadyState id="card">
              <Chaos id="card-input">
                <input aria-label="Card number" />
              </Chaos>
            </SteadyState>
          </ErrorBoundary>
          <SteadyState id="pay" requires={['card']} available={cardWorks}>
            <button disabled={!cardWorks}>Pay</button>
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<DisabledCheckout />);
    expect(report.ok).toBe(true);
    expect(rowOf(report, 'card-input')).toEqual({
      fault: 'card-input',
      outcome: 'contained',
      regions: { card: 'down', pay: 'down' },
      violations: [],
      replay: '?chaos-fault=card-input',
    });
  });

  test('a region that is unavailable in the steady state is a problem', async () => {
    const report = await sweep(
      <Boundary>
        <SteadyState id="card">
          <Chaos id="card-input">card</Chaos>
        </SteadyState>
        <SteadyState id="pay" requires={['card']} available={false}>
          Pay
        </SteadyState>
      </Boundary>,
    );
    expect(report.problems).toContain(
      '"pay" was not available with nothing broken; a region has to be available before a crash to be judged.',
    );
    expect(rowOf(report, 'card-input').regions).toEqual({
      card: 'down',
      pay: 'down',
    });
    expect(report.ok).toBe(false);
  });

  /**
   * Sweeps a card field that crashes and a Pay button outside its boundary,
   * which stays mounted. `available` says whether Pay can be used in the first
   * mount, and then in the one where the card field crashes.
   */
  const sweepPay = (...available: [first: boolean, crash: boolean]) => {
    let mounts = 0;
    let payWorks = true;
    const Pay = () => (
      <SteadyState id="pay" requires={['card']} available={payWorks}>
        <button disabled={!payWorks}>Pay</button>
      </SteadyState>
    );
    return sweep(
      <>
        <Boundary>
          <SteadyState id="card">
            <Chaos id="card-input">card</Chaos>
          </SteadyState>
        </Boundary>
        <Pay />
      </>,
      {
        mount: (element) => {
          payWorks = available[mounts++];
          return mount(element);
        },
      },
    );
  };

  test('a region that is unavailable from the start is down, not half-alive', async () => {
    const report = await sweepPay(false, false);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'contained',
      regions: { card: 'down', pay: 'down' },
      violations: [],
    });
    expect(report.problems).toEqual([
      '"pay" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
    expect(report.ok).toBe(false);
  });

  test('a region that was unavailable only in the first mount is up and judged', async () => {
    const report = await sweepPay(false, true);
    const row = rowOf(report, 'card-input');
    expect(row.regions).toEqual({ card: 'down', pay: 'up' });
    expect(row.violations.map((v) => [v.region, v.kind])).toEqual([
      ['pay', 'half-alive'],
    ]);
    expect(report.problems).toEqual([
      '"pay" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
    expect(report.ok).toBe(false);
  });

  test('a region that is unavailable only before a later crash is a problem and not judged', async () => {
    const report = await sweepPay(true, false);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'contained',
      regions: { card: 'down', pay: 'down' },
      violations: [],
    });
    expect(report.problems).toEqual([
      'Before "card-input" was injected, "pay" was not up as in the baseline, so it was not judged.',
    ]);
    expect(report.ok).toBe(false);
  });

  test('a region that first appears before a later crash, and is unavailable, is a problem', async () => {
    let mounts = 0;
    const Promo = () =>
      mounts === 1 ? null : (
        <SteadyState id="promo" available={false}>
          promo
        </SteadyState>
      );
    const report = await sweep(
      <>
        <Boundary>
          <SteadyState id="card">
            <Chaos id="card-input">card</Chaos>
          </SteadyState>
        </Boundary>
        <Promo />
      </>,
      {
        mount: (element) => {
          mounts++;
          return mount(element);
        },
      },
    );
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'contained',
      regions: { card: 'down' },
      violations: [],
    });
    expect(report.problems).toEqual([
      'Before "card-input" was injected, "promo" was not available; a region has to be available before a crash to be judged.',
    ]);
    expect(report.ok).toBe(false);
  });

  test('a region made unavailable by an unrelated fault is spread', async () => {
    function DisabledByHeader() {
      const [payWorks, setPayWorks] = useState(true);
      return (
        <>
          <ErrorBoundary fallback={null} onError={() => setPayWorks(false)}>
            <SteadyState id="header">
              <Chaos id="header">header</Chaos>
            </SteadyState>
          </ErrorBoundary>
          <SteadyState id="card">card</SteadyState>
          <SteadyState id="pay" requires={['card']} available={payWorks}>
            <button disabled={!payWorks}>Pay</button>
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<DisabledByHeader />);
    const row = rowOf(report, 'header');
    expect(row.outcome).toBe('violated');
    expect(row.regions).toEqual({ header: 'down', card: 'up', pay: 'down' });
    expect(row.violations.map((v) => [v.region, v.kind])).toEqual([
      ['pay', 'spread'],
    ]);
    expect(report.ok).toBe(false);
  });

  test('a fault no boundary catches escapes and takes every region down', async () => {
    const report = await sweep(<Shop bug="bare-header" />);
    const row = rowOf(report, 'header');
    expect(row.outcome).toBe('escaped');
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
      escaped: 0,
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

  test('with React Testing Library, injecting a fault does not warn about act', async () => {
    // RTL sets this itself only when the test runner has globals.
    const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = global.IS_REACT_ACT_ENVIRONMENT;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    try {
      await runBlastRadius(<Shop />, {
        mount: (element) => render(element),
        quietMs: 20,
      });
    } finally {
      global.IS_REACT_ACT_ENVIRONMENT = before;
    }
    const warnings = vi
      .mocked(console.error)
      .mock.calls.filter((args) => String(args[0]).includes('act('));
    expect(warnings).toEqual([]);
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
      { mount: mountNow },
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
    // It waits until the effects it is due have run, not for a time that a
    // busy machine can overrun: the page's after each mount, and then the
    // fallback's after each fault.
    let shown = 0;
    const Shown = () => {
      useEffect(() => void shown++, []);
      return null;
    };
    const settle = vi.fn(async () => {
      const due = settle.mock.calls.length;
      await vi.waitUntil(() => shown === due, { timeout: 4000, interval: 1 });
    });
    const report = await sweep(
      <>
        <Shown />
        {['a', 'b', 'c'].map((id) => (
          <ErrorBoundary key={id} fallback={<Shown />}>
            <SteadyState id={id}>
              <Chaos id={id} />
            </SteadyState>
          </ErrorBoundary>
        ))}
      </>,
      { settle },
    );
    // Once for discovery, then before and after each fault.
    expect(settle).toHaveBeenCalledTimes(1 + 2 * report.rows.length);
    expect(report.sites).toHaveLength(3);
    expect(report.ok).toBe(true);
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
  test('prints the matrix and what broke with its replay', async () => {
    const report = await sweep(
      // An app-level boundary: a header crash blanks the page without escaping.
      <ErrorBoundary fallback={null}>
        <Shop bug="bare-header" />
      </ErrorBoundary>,
    );
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 2 of 3 faults contained, 1 violated, 0 escaped, 0 unreached. NOT OK',
        '',
        'fault \\ region   header  recommendations  checkout  card  pay',
        'header           ○       ✗                ✗         ○     ○    ✗ violated',
        'recommendations  ●       ○                ●         ●     ●    ✓ contained',
        'card-input       ●       ●                ●         ○     ○    ✓ contained',
        '',
        '● up   ○ down, allowed   ✗ hypothesis broken   · not reached',
        '',
        'Violations:',
        '  ✗ recommendations, checkout (spread), when this crashes: header',
        '    All of these parts went down, although "header" is outside them.',
        '    If one error boundary holds what crashed and all of these, give each part its own. If your app removes or disables them together, change that. Parts that are no use apart can say so with requires.',
        '    replay: ?chaos-fault=header',
      ].join('\n'),
    );
  });
});

describe('the README example', () => {
  // README.md, "Measuring the blast radius", shows this report for a shop with
  // the card input inside a boundary of its own.
  test('prints the table the README shows', async () => {
    const report = await sweep(<Shop bug="half-form" />);
    const printed = formatBlastRadius(report);
    const readme = readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n');
    expect(readme).toContain(printed);
    expect(printed).toBe(
      [
        'Blast radius: 2 of 3 faults contained, 1 violated, 0 escaped, 0 unreached. NOT OK',
        '',
        'fault \\ region   header  recommendations  checkout  card  pay',
        'header           ○       ●                ●         ●     ●    ✓ contained',
        'recommendations  ●       ○                ●         ●     ●    ✓ contained',
        'card-input       ●       ●                ●         ○     ✗    ✗ violated',
        '',
        '● up   ○ down, allowed   ✗ hypothesis broken   · not reached',
        '',
        'Violations:',
        '  ✗ card-input → pay (half-alive): "pay" stayed up while "card", which it requires, was down.',
        '    replay: ?chaos-fault=card-input',
      ].join('\n'),
    );
    const fixed = await sweep(<Shop />);
    expect(fixed.ok).toBe(true);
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

// Each test below reproduces a finding from review: it failed before the fix.
describe('runBlastRadius: committed evidence and containment rules', () => {
  class Catch extends Component<
    { fallback?: ReactNode; children?: ReactNode },
    { failed: boolean }
  > {
    override state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    override render() {
      return this.state.failed
        ? (this.props.fallback ?? 'fallback')
        : this.props.children;
    }
  }
  const forever = new Promise<never>(() => {});
  function Suspends(): ReactElement {
    throw forever;
  }

  /** `Shown` counts how often it was put on the screen, once React has run the effects of that. */
  function counted() {
    let shown = 0;
    const Shown = () => {
      useEffect(() => void shown++, []);
      return null;
    };
    return { Shown, shown: () => shown };
  }
  const blank = () => document.body.textContent === '';

  test('a fault thrown only in a transition React abandons is unreached, not contained', async () => {
    // The error fallback suspends, so the transition never commits and the
    // old page stays on screen: nothing shows the fault reached the screen.
    function Screen() {
      const [show, setShow] = useState(false);
      useEffect(() => startTransition(() => setShow(true)), []);
      return (
        <SteadyState id="screen">
          <Suspense fallback="Loading">
            {show ? (
              <Catch fallback={<Suspends />}>
                <Chaos id="candidate">new page</Chaos>
              </Catch>
            ) : (
              'old page'
            )}
          </Suspense>
        </SteadyState>
      );
    }
    const report = await sweep(<Screen />, { quietMs: 420, timeoutMs: 2000 });
    expect(report.sites).toEqual(['candidate']);
    expect(rowOf(report, 'candidate').outcome).toBe('unreached');
    expect(report.ok).toBe(false);
  });

  test('a requested fault in a Suspense branch that never commits is unreached', async () => {
    function Page() {
      const [ready, setReady] = useState(false);
      useEffect(() => startTransition(() => setReady(true)), []);
      return (
        <>
          <Catch>
            <Chaos id="known">known</Chaos>
          </Catch>
          <SteadyState id="page">
            <Suspense fallback="loading">
              {ready ? (
                <>
                  <Catch>
                    <Chaos id="candidate">new page</Chaos>
                  </Catch>
                  <Suspends />
                </>
              ) : (
                'old page'
              )}
            </Suspense>
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />, { faults: ['candidate'] });
    expect(rowOf(report, 'known').outcome).toBe('contained');
    expect(rowOf(report, 'candidate').outcome).toBe('unreached');
    expect(report.ok).toBe(false);
  });

  test('a shared site id is judged where each instance threw', async () => {
    const report = await sweep(
      <>
        <Catch>
          <SteadyState id="left">
            <Chaos id="price">L</Chaos>
          </SteadyState>
        </Catch>
        <Catch>
          <SteadyState id="right">
            <Chaos id="price">R</Chaos>
          </SteadyState>
        </Catch>
      </>,
    );
    expect(rowOf(report, 'price')).toMatchObject({
      outcome: 'contained',
      regions: { left: 'down', right: 'down' },
    });
    expect(report.ok).toBe(true);
  });

  test('a site that moved after the first render is judged where it is now', async () => {
    function Relocated() {
      const [ready, setReady] = useState(false);
      useLayoutEffect(() => setReady(true), []);
      return (
        <>
          <Catch>
            <SteadyState id="left">
              {!ready && <Chaos id="price">L</Chaos>}
            </SteadyState>
          </Catch>
          <Catch>
            <SteadyState id="right">
              {ready && <Chaos id="price">R</Chaos>}
            </SteadyState>
          </Catch>
        </>
      );
    }
    const report = await sweep(<Relocated />);
    expect(rowOf(report, 'price')).toMatchObject({
      outcome: 'contained',
      regions: { left: 'up', right: 'down' },
    });
  });

  test('a requested site that first renders during its own run is judged where it threw', async () => {
    let mounts = 0;
    function Late() {
      return (
        <>
          <Catch>
            <SteadyState id="nav">
              <Chaos id="nav">nav</Chaos>
            </SteadyState>
          </Catch>
          <Catch>
            <SteadyState id="chart">
              {mounts > 1 ? <Chaos id="extra">units</Chaos> : 'no units'}
            </SteadyState>
          </Catch>
        </>
      );
    }
    const report = await sweep(<Late />, {
      faults: ['extra'],
      mount: (element) => {
        mounts++;
        return mount(element);
      },
    });
    expect(rowOf(report, 'extra')).toMatchObject({
      outcome: 'contained',
      regions: { nav: 'up', chart: 'down' },
    });
  });

  test('requires and scope follow what is committed now, not the first mount', async () => {
    function Changing({ keyed }: { keyed: boolean }) {
      const [ready, setReady] = useState(false);
      useLayoutEffect(() => setReady(true), []);
      return (
        <>
          <Catch>
            <SteadyState id="card">
              <Chaos id="swipe">card</Chaos>
            </SteadyState>
          </Catch>
          <SteadyState
            key={keyed && ready ? 1 : 0}
            id="pay"
            requires={ready ? ['card'] : []}
          >
            pay
          </SteadyState>
        </>
      );
    }
    for (const keyed of [false, true]) {
      const report = await sweep(<Changing keyed={keyed} />);
      expect(report.regions).toEqual([
        { id: 'card', requires: [] },
        { id: 'pay', requires: ['card'] },
      ]);
      expect(rowOf(report, 'swipe').violations).toEqual([
        {
          fault: 'swipe',
          region: 'pay',
          kind: 'half-alive',
          message: '"pay" stayed up while "card", which it requires, was down.',
        },
      ]);
    }
  });

  test('regions do not excuse each other for an unrelated fault', async () => {
    const report = await sweep(
      <Catch>
        <SteadyState id="ad">
          <Chaos id="ad">ad</Chaos>
        </SteadyState>
        <SteadyState id="pay" requires={['card']}>
          <SteadyState id="card">card</SteadyState>
        </SteadyState>
      </Catch>,
    );
    // pay requires card and holds it, so neither explains the other's loss.
    expect(
      rowOf(report, 'ad').violations.map((v) => [v.region, v.kind]),
    ).toEqual([
      ['pay', 'spread'],
      ['card', 'spread'],
    ]);
    expect(report.ok).toBe(false);
  });

  test('a loss explained by a required region is reported once, at its source', async () => {
    const report = await sweep(
      <Catch>
        <SteadyState id="ad">
          <Chaos id="ad">ad</Chaos>
        </SteadyState>
        <SteadyState id="cart">cart</SteadyState>
        <SteadyState id="checkout" requires={['cart']}>
          checkout
        </SteadyState>
      </Catch>,
    );
    const row = rowOf(report, 'ad');
    expect(row.regions).toEqual({ ad: 'down', cart: 'down', checkout: 'down' });
    expect(row.violations.map((v) => [v.region, v.kind])).toEqual([
      ['cart', 'spread'],
    ]);
  });

  test('two regions that require each other do not excuse each other', async () => {
    const report = await sweep(
      <Catch>
        <SteadyState id="widget">
          <Chaos id="widget">widget</Chaos>
        </SteadyState>
        <SteadyState id="subtotal" requires={['total']} />
        <SteadyState id="total" requires={['subtotal']} />
      </Catch>,
    );
    expect(
      rowOf(report, 'widget').violations.map((v) => [v.region, v.kind]),
    ).toEqual([
      ['subtotal', 'spread'],
      ['total', 'spread'],
    ]);
    expect(report.ok).toBe(false);
  });

  test('an escape fails even when the only region holds the fault', async () => {
    const report = await sweep(
      <SteadyState id="page">
        <Chaos id="widget">Hi</Chaos>
      </SteadyState>,
    );
    expect(rowOf(report, 'widget')).toMatchObject({
      outcome: 'escaped',
      regions: { page: 'down' },
    });
    expect(report.summary.escaped).toBe(1);
    expect(report.ok).toBe(false);
    expect(formatBlastRadius(report)).toContain('✗ escaped every boundary');
  });

  test('a site that keeps mounting and unmounting is still changing, not settled', async () => {
    function Blink() {
      const [on, setOn] = useState(true);
      useEffect(() => {
        const timer = setInterval(() => setOn((value) => !value), 5);
        return () => clearInterval(timer);
      }, []);
      return (
        <>
          <SteadyState id="always">always</SteadyState>
          <Catch>{on && <Chaos id="blink">blink</Chaos>}</Catch>
        </>
      );
    }
    const report = await sweep(<Blink />, { quietMs: 40, timeoutMs: 120 });
    expect(report.problems).toContain(
      'The app was still changing after 120 ms with no faults; raise timeoutMs.',
    );
    expect(report.ok).toBe(false);
  });

  test('a boundary that keeps resetting into the fault is still changing, not settled', async () => {
    class Retrying extends Catch {
      private timer: ReturnType<typeof setTimeout> | undefined;
      override componentDidCatch() {
        this.timer = setTimeout(() => this.setState({ failed: false }), 8);
      }
      override componentWillUnmount() {
        clearTimeout(this.timer);
      }
    }
    const report = await sweep(
      <>
        <SteadyState id="shell">shell</SteadyState>
        <Retrying>
          <Chaos id="retry">ok</Chaos>
        </Retrying>
      </>,
      { quietMs: 80, timeoutMs: 250 },
    );
    expect(report.problems).toContain(
      'The app was still changing after 250 ms with "retry" failing; raise timeoutMs.',
    );
    expect(report.ok).toBe(false);
  });

  test('a region whose requires change after the fault is judged by what it was, and stays up', async () => {
    // The card boundary tells its parent it caught, and Pay's requires grow.
    // The same Pay stays on screen: it is up, and half-alive.
    class Notify extends Component<
      { notify: () => void; children?: ReactNode },
      { failed: boolean }
    > {
      override state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      override componentDidCatch() {
        this.props.notify();
      }
      override render() {
        return this.state.failed ? 'fallback' : this.props.children;
      }
    }
    function Page() {
      const [failed, setFailed] = useState(false);
      return (
        <>
          <SteadyState id="nav">nav</SteadyState>
          <Notify notify={() => setFailed(true)}>
            <SteadyState id="card">
              <Chaos id="x">card</Chaos>
            </SteadyState>
          </Notify>
          <SteadyState id="pay" requires={failed ? ['card', 'nav'] : ['card']}>
            <button>pay</button>
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />);
    const row = rowOf(report, 'x');
    expect(row.regions).toEqual({ nav: 'up', card: 'down', pay: 'up' });
    expect(row.violations.map((v) => [v.region, v.kind])).toEqual([
      ['pay', 'half-alive'],
    ]);
    expect(report.ok).toBe(false);
  });

  test('a repeated region id is a problem, so no copy hides behind another', async () => {
    const panels = await sweep(
      <Catch>
        <SteadyState id="panel">
          <Chaos id="price">P</Chaos>
        </SteadyState>
        <SteadyState id="panel">bare unrelated panel</SteadyState>
      </Catch>,
    );
    expect(panels.problems).toContain(
      'The region id "panel" is on screen 2 times; give each region its own id.',
    );
    expect(panels.ok).toBe(false);
    const pays = await sweep(
      <>
        <Catch>
          <SteadyState id="card">
            <Chaos id="x">card</Chaos>
          </SteadyState>
          <SteadyState id="pay" requires={['card']}>
            pay one
          </SteadyState>
        </Catch>
        <SteadyState id="pay" requires={['card']}>
          pay two
        </SteadyState>
      </>,
    );
    expect(pays.problems).toContain(
      'The region id "pay" is on screen 2 times; give each region its own id.',
    );
    expect(pays.ok).toBe(false);
  });

  test('a requested fault with nothing on screen is not injected, and a later crash is not blamed on it', async () => {
    for (const why of ['crash', 'late']) {
      const { Shown, shown } = counted();
      let update: (state: string) => void = () => {};
      function AsyncPage() {
        const [state, setState] = useState('ok');
        update = setState;
        if (state === 'crash') throw new Error('session expired');
        return (
          <>
            <Shown />
            <SteadyState id="page">page</SteadyState>
            <Catch fallback={<Shown />}>
              <Chaos id="x">x</Chaos>
            </Catch>
            {state === 'late' && (
              <>
                <Shown />
                <Chaos id="missing">later</Chaos>
              </>
            )}
          </>
        );
      }
      let settles = 0;
      const report = await sweep(<AsyncPage />, {
        faults: ['missing'],
        // Discovery, before and after "x", and before "missing". There would
        // be a fifth only if "missing" had been injected.
        settle: async () => {
          const due = ++settles;
          if (due === 5) update(why);
          await until(() =>
            due === 5 && why === 'crash' ? blank() : shown() === due,
          );
        },
      });
      expect(rowOf(report, 'missing')).toMatchObject({
        outcome: 'unreached',
        violations: [],
      });
      expect(report.summary.escaped).toBe(0);
      expect(settles).toBe(4);
    }
  });

  test('an unrelated error that escapes after the fault is a problem, not an escape', async () => {
    const { Shown, shown } = counted();
    let update: (state: string) => void = () => {};
    function AsyncPage() {
      const [state, setState] = useState('ok');
      update = setState;
      if (state === 'crash') throw new Error('session expired');
      return (
        <>
          <Shown />
          <SteadyState id="page">page</SteadyState>
          <Catch>
            <SteadyState id="widget">
              <Chaos id="x">x</Chaos>
            </SteadyState>
          </Catch>
        </>
      );
    }
    let settles = 0;
    const report = await sweep(<AsyncPage />, {
      // Discovery, then before and after "x": crash while "x" is failing.
      settle: async () => {
        const due = ++settles;
        if (due === 3) update('crash');
        await until(due === 3 ? blank : () => shown() === due);
      },
    });
    expect(rowOf(report, 'x').outcome).not.toBe('escaped');
    expect(rowOf(report, 'x').violations).toEqual([]);
    expect(report.problems).toContain(
      'While "x" was failing, an error that is not the injected fault escaped every boundary, so the row was not judged: Error: session expired',
    );
    expect(report.ok).toBe(false);
  });

  test('a region named __proto__ is kept and judged like any other', async () => {
    const report = await sweep(
      <>
        <Catch>
          <SteadyState id="__proto__">
            <Chaos id="card">card</Chaos>
          </SteadyState>
        </Catch>
        <SteadyState id="pay" requires={['__proto__']}>
          pay
        </SteadyState>
      </>,
    );
    const row = rowOf(report, 'card');
    expect(Object.keys(row.regions)).toEqual(['__proto__', 'pay']);
    expect(row.regions.__proto__).toBe('down');
    expect(row.violations.map((v) => [v.region, v.kind])).toEqual([
      ['pay', 'half-alive'],
    ]);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});

/**
 * `available={false}` says that a mounted part is out of use (issue 78). After a
 * crash that means what leaving out the wrapper means, but the children stay
 * mounted. Before one it is a problem, because then nothing can be judged.
 */
describe('<SteadyState available>', () => {
  /** A card field in a boundary of its own, and a Pay button that is disabled when it crashes. */
  function Checkout({
    pay = (works, button) => (
      <SteadyState id="pay" requires={['card']} available={works}>
        {button}
      </SteadyState>
    ),
    label = 'Pay',
    rest,
  }: {
    pay?: (works: boolean, button: ReactElement) => ReactNode;
    label?: ReactNode;
    rest?: (works: boolean) => ReactNode;
  }) {
    const [works, setWorks] = useState(true);
    return (
      <>
        <ErrorBoundary fallback={null} onError={() => setWorks(false)}>
          <SteadyState id="card">
            <Chaos id="card-input">card</Chaos>
          </SteadyState>
        </ErrorBoundary>
        {pay(works, <button disabled={!works}>{label}</button>)}
        {rest?.(works)}
      </>
    );
  }
  /** The regions and violations of the row in which the card crashes. */
  async function crash(
    app: ReactElement,
    options?: Partial<BlastRadiusOptions>,
  ) {
    const report = await sweep(app, options);
    const { outcome, regions, violations } = rowOf(report, 'card-input');
    expect(report.problems).toEqual([]);
    return {
      outcome,
      regions,
      found: violations.map((v) => [v.region, v.kind]),
    };
  }

  test('a button disabled because the card crashed is down, as it should be', async () => {
    expect(await crash(<Checkout />)).toEqual({
      outcome: 'contained',
      regions: { card: 'down', pay: 'down' },
      found: [],
    });
  });

  test('a disabled button that does not say so is still up, and half-alive', async () => {
    for (const available of [undefined, true]) {
      const report = await crash(
        <Checkout
          pay={(_, button) => (
            <SteadyState id="pay" requires={['card']} available={available}>
              {button}
            </SteadyState>
          )}
        />,
      );
      expect(report.regions).toEqual({ card: 'down', pay: 'up' });
      expect(report.found).toEqual([['pay', 'half-alive']]);
    }
  });

  test('the children stay mounted, and keep their state', async () => {
    const mounted = vi.fn();
    const unmounted = vi.fn();
    function Label() {
      const [label] = useState(() => `Pay ${mounted.mock.calls.length}`);
      useEffect(() => {
        mounted();
        return unmounted;
      }, []);
      return <>{label}</>;
    }
    const left: unknown[] = [];
    await sweep(<Checkout label={<Label />} />, {
      mount: async (element) => {
        const unmount = await mount(element);
        return () => {
          left.push([
            document.querySelector('button')?.outerHTML,
            mounted.mock.calls.length,
            unmounted.mock.calls.length,
          ]);
          unmount();
        };
      },
    });
    expect(left).toEqual([
      ['<button>Pay 0</button>', 1, 0],
      // One more mount, for the row. The crash itself added none.
      ['<button disabled="">Pay 1</button>', 2, 1],
    ]);
  });

  test('disabling a part that has nothing to do with the crash is spread', async () => {
    const report = await crash(
      <Checkout
        rest={(works) => (
          <SteadyState id="search" available={works}>
            search
          </SteadyState>
        )}
      />,
    );
    expect(report.regions).toEqual({
      card: 'down',
      pay: 'down',
      search: 'down',
    });
    expect(report.found).toEqual([['search', 'spread']]);
  });

  test('a part that needs one out of use has to be down too', async () => {
    const receipt = (says: boolean) => (
      <Checkout
        rest={(works) => (
          <SteadyState
            id="receipt"
            requires={['pay']}
            available={!says || works}
          >
            receipt
          </SteadyState>
        )}
      />
    );
    expect((await crash(receipt(false))).found).toEqual([
      ['receipt', 'half-alive'],
    ]);
    expect((await crash(receipt(true))).found).toEqual([]);
  });

  test('it speaks for its own region, and not for one inside it', async () => {
    const form = (inner: (works: boolean) => boolean) => (
      <Checkout
        pay={(works, button) => (
          <SteadyState id="form" requires={['card']} available={works}>
            <SteadyState id="pay" requires={['card']} available={inner(works)}>
              {button}
            </SteadyState>
          </SteadyState>
        )}
      />
    );
    expect(await crash(form(() => true))).toMatchObject({
      regions: { card: 'down', form: 'down', pay: 'up' },
      found: [['pay', 'half-alive']],
    });
    expect((await crash(form((works) => works))).found).toEqual([]);
  });

  test('a region that crashes inside one that then goes out of use is judged by where it was', async () => {
    function Form() {
      const [works, setWorks] = useState(true);
      return (
        <SteadyState id="form" available={works}>
          <ErrorBoundary fallback={null} onError={() => setWorks(false)}>
            <Chaos id="card-input">card</Chaos>
          </ErrorBoundary>
          <SteadyState id="help">help</SteadyState>
        </SteadyState>
      );
    }
    expect(await crash(<Form />)).toEqual({
      outcome: 'contained',
      regions: { form: 'down', help: 'up' },
      found: [],
    });
  });

  test('a part that is usable again when the page has settled is up', async () => {
    /** Goes out of use with the card, and comes back as soon as React has shown that. */
    function Back({ works }: { works: boolean }) {
      const [back, setBack] = useState(false);
      useLayoutEffect(() => setBack(!works), [works]);
      return (
        <>
          <SteadyState id="search" available={works || back}>
            search
          </SteadyState>
          <SteadyState id="pay" requires={['card']} available={works || back}>
            pay
          </SteadyState>
        </>
      );
    }
    const report = await crash(
      <Checkout pay={(works) => <Back works={works} />} />,
    );
    expect(report.regions).toEqual({ card: 'down', search: 'up', pay: 'up' });
    expect(report.found).toEqual([['pay', 'half-alive']]);
  });

  test('a part that goes in and out of use is still changing, not settled', async () => {
    function Flicker() {
      const [on, setOn] = useState(true);
      useEffect(() => {
        const timer = setInterval(() => setOn((value) => !value), 5);
        return () => clearInterval(timer);
      }, []);
      return <SteadyState id="flicker" available={on} />;
    }
    const report = await sweep(<Checkout rest={() => <Flicker />} />, {
      quietMs: 40,
      timeoutMs: 120,
    });
    expect(report.problems).toContain(
      'The app was still changing after 120 ms with no faults; raise timeoutMs.',
    );
  });

  test('a part out of use from the start is a problem, keeps its place, and is not judged', async () => {
    const report = await sweep(
      <>
        <SteadyState id="nav">nav</SteadyState>
        <SteadyState id="closed" available={false}>
          <SteadyState id="help">help</SteadyState>
        </SteadyState>
        <Boundary>
          <SteadyState id="menu">
            <Chaos id="menu">menu</Chaos>
          </SteadyState>
          {/* The menu for a small screen, there but not in use. */}
          <SteadyState id="menu" available={false}>
            <SteadyState id="list">list</SteadyState>
          </SteadyState>
        </Boundary>
      </>,
    );
    expect(report.regions.map((r) => r.id)).toEqual([
      'nav',
      'closed',
      'help',
      'menu',
      'list',
    ]);
    // An id may be on the screen once, whether the parts are in use or not.
    expect(report.problems).toEqual([
      'The region id "menu" is on screen 2 times; give each region its own id.',
      '"closed" was not available with nothing broken; a region has to be available before a crash to be judged.',
      '"menu" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
    expect(report.ok).toBe(false);
    // "closed" is down, and nobody is blamed for it. "help" inside it is judged.
    // "list" sits inside a "menu", and one of that name went down as allowed.
    expect(rowOf(report, 'menu')).toMatchObject({
      outcome: 'contained',
      regions: { nav: 'up', closed: 'down', help: 'up', menu: 'down' },
      violations: [],
    });
  });

  test('the printed report does not say that a part out of use from the start was allowed to fall', async () => {
    const report = await sweep(
      <Checkout
        rest={() => (
          <SteadyState id="closed" available={false}>
            closed
          </SteadyState>
        )}
      />,
    );
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 1 of 1 faults contained, 0 violated, 0 escaped, 0 unreached. NOT OK',
        '! "closed" was not available with nothing broken; a region has to be available before a crash to be judged.',
        '',
        'fault \\ region  card  pay  closed',
        'card-input      ○     ○    ○       ✓ contained',
        '',
        '● up   ○ down, allowed or not judged   ✗ hypothesis broken   · not reached',
      ].join('\n'),
    );

    // One that was up the first time, and down only before the crash.
    let mounts = 0;
    const Late = () => <SteadyState id="late" available={mounts === 1} />;
    const late = await sweep(<Checkout rest={() => <Late />} />, {
      mount: (element) => {
        mounts++;
        return mount(element);
      },
    });
    expect(formatBlastRadius(late)).toContain('○ down, allowed or not judged');
  });

  test('a report in which every part was judged prints the legend of 2.1, whatever its problems', async () => {
    const legend =
      '● up   ○ down, allowed   ✗ hypothesis broken   · not reached';
    expect(formatBlastRadius(await sweep(<Checkout />))).toContain(legend);
    const problem = await sweep(
      <Checkout rest={() => <SteadyState id="help" requires={['nobody']} />} />,
    );
    expect(problem.problems).toHaveLength(1);
    expect(formatBlastRadius(problem)).toContain(legend);
    // Nor when the part that was not judged is in a row that proves nothing.
    const unreached = await sweep(
      <>
        <Chaos id="card-input" enabled={false} />
        <SteadyState id="closed" available={false} />
      </>,
      { faults: ['card-input'] },
    );
    expect(unreached.summary.unreached).toBe(1);
    expect(formatBlastRadius(unreached)).toContain(legend);
  });

  test('a part that is in use only once the page has loaded keeps its place in the report', async () => {
    function Late() {
      const [loaded, setLoaded] = useState(false);
      useLayoutEffect(() => setLoaded(true), []);
      return (
        <>
          <SteadyState id="checkout" available={loaded}>
            checkout
          </SteadyState>
          <Boundary>
            <SteadyState id="summary">
              <Chaos id="summary">summary</Chaos>
            </SteadyState>
          </Boundary>
        </>
      );
    }
    const report = await sweep(<Late />);
    expect(report.regions.map((r) => r.id)).toEqual(['checkout', 'summary']);
    expect(report.ok).toBe(true);
  });

  test('no part in use, or one that needs a part out of use, is a problem', async () => {
    const closed = await sweep(
      <Boundary>
        <Chaos id="a">
          <SteadyState id="closed" available={false} />
        </Chaos>
      </Boundary>,
    );
    expect(closed.problems).toEqual([
      '"closed" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
    const needs = await sweep(
      <Boundary>
        <Chaos id="a">
          <SteadyState id="closed" available={false} />
          <SteadyState id="pay" requires={['closed']} />
        </Chaos>
      </Boundary>,
    );
    // It did render, so what "pay" requires is no unknown region.
    expect(needs.problems).toEqual([
      '"closed" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
  });

  test('a part that was in use the first time, but not before a crash, is not judged', async () => {
    let mounts = 0;
    const Pay = () => {
      const [available] = useState(() => mounts === 1);
      return <SteadyState id="pay" requires={['card']} available={available} />;
    };
    const report = await sweep(<Checkout pay={() => <Pay />} />, {
      mount: (element) => {
        mounts++;
        return mount(element);
      },
    });
    expect(report.problems).toEqual([
      'Before "card-input" was injected, "pay" was not up as in the baseline, so it was not judged.',
    ]);
    expect(rowOf(report, 'card-input')).toMatchObject({
      regions: { card: 'down', pay: 'down' },
      violations: [],
    });
  });

  test('a second part of the same id, there only before a crash and out of use, is a problem', async () => {
    let mounts = 0;
    const Spare = () =>
      mounts === 1 ? null : (
        <SteadyState id="help" available={false}>
          spare help
        </SteadyState>
      );
    const report = await sweep(
      <Checkout
        rest={() => (
          <>
            <SteadyState id="help">help</SteadyState>
            <Spare />
          </>
        )}
      />,
      {
        mount: (element) => {
          mounts++;
          return mount(element);
        },
      },
    );
    expect(report.problems).toEqual([
      'The region id "help" is on screen 2 times; give each region its own id.',
    ]);
    expect(rowOf(report, 'card-input').regions.help).toBe('up');
  });

  test('only what React has put on the screen counts', async () => {
    const plain = await crash(<Checkout />);
    const strict = await crash(
      <StrictMode>
        <Checkout />
      </StrictMode>,
    );
    expect(strict).toEqual(plain);

    // The page starts to disable the button in a transition that never ends,
    // so on the screen the button is as it was.
    const forever = new Promise<never>(() => {});
    const Never = (): ReactElement => {
      throw forever;
    };
    const tried = vi.fn();
    function Pay({ works }: { works: boolean }) {
      const [closing, setClosing] = useState(false);
      useEffect(() => {
        if (!works) startTransition(() => setClosing(true));
      }, [works]);
      if (closing) tried();
      return (
        <Suspense fallback="loading">
          <SteadyState id="pay" requires={['card']} available={!closing}>
            pay
          </SteadyState>
          {closing && <Never />}
        </Suspense>
      );
    }
    let settles = 0;
    const abandoned = await crash(
      <Checkout pay={(works) => <Pay works={works} />} />,
      {
        // Discovery, before the crash, and then until React has tried.
        settle: async () => {
          if (++settles === 3) await until(() => tried.mock.calls.length > 0);
        },
      },
    );
    expect(tried).toHaveBeenCalled();
    expect(abandoned.regions).toEqual({ card: 'down', pay: 'up' });
    expect(abandoned.found).toEqual([['pay', 'half-alive']]);
  });

  test('outside a sweep it does nothing: the children stay as they are', () => {
    const page = (available: boolean | undefined) => (
      <SteadyState id="x" available={available}>
        <input />
      </SteadyState>
    );
    const { container, rerender } = render(page(undefined));
    const input = container.querySelector('input')!;
    input.value = 'typed';
    for (const available of [false, true, false]) {
      rerender(page(available));
      expect(container.innerHTML).toBe('<input>');
      expect(container.firstChild).toBe(input);
      expect(input.value).toBe('typed');
    }
  });
});
