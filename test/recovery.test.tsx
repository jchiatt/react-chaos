/**
 * `runRecovery` (issue 79): a blast radius that goes on. Once a crash is judged,
 * the fault ends, the test does what a person would do, and every region that
 * was up before the crash has to be up again.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  Component,
  StrictMode,
  Suspense,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Chaos, SteadyState, useChaos } from '../src';
import {
  formatBlastRadius,
  runBlastRadius,
  runRecovery,
  type BlastRadiusOptions,
  type BlastRadiusReport,
  type RecoveryOptions,
  type RecoveryReport,
} from '../src/experiment';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tryAgain = () => fireEvent.click(screen.getByText('Try again'));

/** `render` returns once the page is up, and `recover` is a plain click. */
const sweep = (app: ReactElement, options: Partial<RecoveryOptions> = {}) =>
  runRecovery(app, {
    mount: (element) => render(element),
    quietMs: 20,
    recover: tryAgain,
    ...options,
  });

const rowOf = (report: RecoveryReport, fault: string) =>
  report.rows.find((row) => row.fault === fault)!;
const stuck = (report: RecoveryReport) =>
  report.violations
    .filter((v) => v.kind === 'stuck')
    .map((v) => [v.fault, v.region]);

const card = (
  <SteadyState id="card">
    <Chaos id="card-input">card</Chaos>
  </SteadyState>
);

const pay = (
  <SteadyState id="pay" requires={['card']}>
    pay
  </SteadyState>
);

function Boundary({
  children,
  spare,
  button = true,
  works = true,
  onReset,
}: {
  children: ReactNode;
  /** What the fallback shows beside its button. */
  spare?: ReactNode;
  button?: boolean;
  /** Whether the button does anything. */
  works?: boolean;
  onReset?: () => void;
}) {
  return (
    <ErrorBoundary
      onReset={onReset}
      fallbackRender={({ resetErrorBoundary }) => (
        <>
          {spare}
          {button && (
            <button onClick={works ? resetErrorBoundary : undefined}>
              Try again
            </button>
          )}
        </>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/**
 * The page disables Pay when the card field crashes. `remembers`: it enables Pay
 * again when the card field is back.
 */
function Checkout({ remembers }: { remembers: boolean }) {
  const [works, setWorks] = useState(true);
  return (
    <>
      <ErrorBoundary
        onError={() => setWorks(false)}
        onReset={() => remembers && setWorks(true)}
        fallbackRender={({ resetErrorBoundary }) => (
          <button onClick={resetErrorBoundary}>Try again</button>
        )}
      >
        {card}
      </ErrorBoundary>
      <SteadyState id="pay" requires={['card']} available={works}>
        <button disabled={!works}>Pay</button>
      </SteadyState>
    </>
  );
}

describe('runRecovery', () => {
  test('a "Try again" that works brings every region back', async () => {
    const report = await sweep(<Checkout remembers />);
    expect(report.ok).toBe(true);
    expect(report.rows).toEqual([
      {
        fault: 'card-input',
        outcome: 'contained',
        regions: { card: 'down', pay: 'down' },
        recovery: { card: 'up', pay: 'up' },
        violations: [],
        replay: '?chaos-fault=card-input',
      },
    ]);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  test('Pay left disabled after the card field returned is stuck', async () => {
    const report = await sweep(<Checkout remembers={false} />);
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([]);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'violated',
      regions: { card: 'down', pay: 'down' },
      recovery: { card: 'up', pay: 'down' },
      violations: [
        {
          fault: 'card-input',
          region: 'pay',
          kind: 'stuck',
          message:
            '"pay" went down when "card-input" crashed, and did not come back.',
        },
      ],
    });
    expect(report.summary.violated).toBe(1);
    expect(report.violations).toEqual(rowOf(report, 'card-input').violations);
  });

  test('a survivor that the page disables while recovering is stuck, though it is still mounted', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <Boundary onReset={() => setOpen(false)}>{card}</Boundary>
          <SteadyState id="basket" available={open}>
            basket
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />);
    expect(rowOf(report, 'card-input')).toMatchObject({
      regions: { card: 'down', basket: 'up' },
      recovery: { card: 'up', basket: 'down' },
    });
    expect(report.violations.map((v) => v.message)).toEqual([
      '"basket" survived the crash of "card-input", but was lost while recovering.',
    ]);
  });

  test('a part out of use before the crash is a problem, and not stuck', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Boundary onReset={() => setOpen(true)}>{card}</Boundary>
          <SteadyState id="basket" available={open}>
            basket
          </SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'contained',
      regions: { card: 'down', basket: 'down' },
      recovery: { card: 'up', basket: 'down' },
      violations: [],
    });
    expect(formatBlastRadius(report)).toContain(
      'card-input      ↑     ○       ✓ contained, way back of "basket" not checked',
    );
    expect(report.problems).toEqual([
      '"basket" was not available with nothing broken; a region has to be available before a crash to be judged.',
    ]);
    expect(report.ok).toBe(false);
  });

  test('a button that does nothing leaves every lost region stuck, in tree order', async () => {
    const report = await sweep(
      <>
        <SteadyState id="nav">nav</SteadyState>
        <Boundary works={false}>
          <SteadyState id="checkout">
            {card}
            <SteadyState id="pay" requires={['card']}>
              pay
            </SteadyState>
          </SteadyState>
        </Boundary>
      </>,
    );
    expect(report.problems).toEqual([]);
    expect(stuck(report)).toEqual([
      ['card-input', 'checkout'],
      ['card-input', 'card'],
      ['card-input', 'pay'],
    ]);
    expect(rowOf(report, 'card-input').recovery).toEqual({
      nav: 'up',
      checkout: 'down',
      card: 'down',
      pay: 'down',
    });
  });

  test('a fallback with no button: the printed report says what is missing', async () => {
    const report = await sweep(
      <>
        <Boundary button={false}>{card}</Boundary>
        <Boundary>
          <SteadyState id="reviews">
            <Chaos id="reviews">reviews</Chaos>
          </SteadyState>
        </Boundary>
      </>,
      {
        recover: () =>
          fireEvent.click(screen.getByRole('button', { name: 'Try again' })),
      },
    );
    // The sweep went on to the next fault, and that one comes back.
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 1 of 2 faults contained, 1 violated, 0 escaped, 0 unreached. NOT OK',
        '! recover failed after "card-input" crashed: TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "Try again"',
        '',
        'fault \\ region  card  reviews',
        'card-input      ✗     ●        ✗ violated, stuck',
        'reviews         ●     ↑        ✓ contained, nothing stuck',
        '',
        '● up   ↑ down, then up again   ○ down, way back not checked   ✗ hypothesis broken   · not reached',
        '',
        'Violations:',
        '  ✗ card-input → card (stuck): "card" went down when "card-input" crashed, and did not come back.',
        '    the crash, not the way back: ?chaos-fault=card-input',
      ].join('\n'),
    );
  });

  test('a region that survived the crash and is lost while recovering is stuck', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <Boundary onReset={() => setOpen(false)}>{card}</Boundary>
          {open && <SteadyState id="basket">basket</SteadyState>}
        </>
      );
    }
    const report = await sweep(<Page />);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'violated',
      regions: { card: 'down', basket: 'up' },
      recovery: { card: 'up', basket: 'down' },
    });
    expect(report.violations.map((v) => v.message)).toEqual([
      '"basket" survived the crash of "card-input", but was lost while recovering.',
    ]);
  });

  test('a survivor that is mounted anew while recovering is still there', async () => {
    function Page() {
      const [visit, setVisit] = useState(0);
      return (
        <>
          <Boundary onReset={() => setVisit(1)}>{card}</Boundary>
          <SteadyState key={visit} id="basket">
            basket
          </SteadyState>
        </>
      );
    }
    expect((await sweep(<Page />)).ok).toBe(true);
  });

  test('a mounted region that is given to another part while recovering is not the one that was lost', async () => {
    function Page() {
      const [product, setProduct] = useState('mug');
      return (
        <SteadyState id={product}>
          <Boundary onReset={() => setProduct('bowl')}>{card}</Boundary>
        </SteadyState>
      );
    }
    const report = await sweep(<Page />);
    expect(rowOf(report, 'card-input').recovery).toEqual({
      mug: 'down',
      card: 'up',
    });
    expect(report.violations.map((v) => v.message)).toEqual([
      '"mug" survived the crash of "card-input", but was lost while recovering.',
    ]);
  });

  test('onRow and recover are called as methods of the options', async () => {
    const options = {
      mount: (element: ReactElement) => render(element),
      seen: [] as string[],
      onRow(row: { fault: string }) {
        this.seen.push(`row ${row.fault}`);
      },
    };
    await runBlastRadius(<Boundary>{card}</Boundary>, options);
    await runRecovery(<Boundary>{card}</Boundary>, {
      ...options,
      recover(fault: string) {
        options.seen.push(`recover ${fault}`, typeof this.mount);
      },
    });
    expect(options.seen).toEqual([
      'row card-input',
      'recover card-input',
      'function',
      'row card-input',
    ]);
  });

  test('a violation found before the way back is kept beside it', async () => {
    const report = await sweep(
      <Boundary works={false}>
        {card}
        <SteadyState id="ad">ad</SteadyState>
      </Boundary>,
    );
    expect(report.violations.map((v) => [v.region, v.kind])).toEqual([
      ['ad', 'spread'],
      ['card', 'stuck'],
      ['ad', 'stuck'],
    ]);
    const back = await sweep(
      <Boundary>
        {card}
        <SteadyState id="ad">ad</SteadyState>
      </Boundary>,
    );
    expect(back.violations.map((v) => [v.region, v.kind])).toEqual([
      ['ad', 'spread'],
    ]);
    expect(rowOf(back, 'card-input').recovery).toEqual({
      card: 'up',
      ad: 'up',
    });
    expect(formatBlastRadius(back)).toContain('✗ violated, nothing stuck');
  });

  describe('a fallback that shows a stand-in under the same id', () => {
    const standIn = (id: string, children?: ReactNode) => (
      <SteadyState id={id}>
        by phone
        {children}
      </SteadyState>
    );
    const tell = (id: string, fault = 'card-input') =>
      `While "${fault}" was failing, a fallback showed a region "${id}" too, so nobody can tell whether the real one came back; give the stand-in an id of its own.`;
    /**
     * The fallback and the page are one element each, of one type and in one
     * place, so React keeps the stand-in's instance when the page comes back.
     */
    const sharing = (
      page: ReactElement,
      spare: (retry: ReactNode) => ReactElement,
      works = true,
    ) => (
      <ErrorBoundary
        fallbackRender={({ resetErrorBoundary }) =>
          spare(
            <button onClick={works ? resetErrorBoundary : undefined}>
              Try again
            </button>,
          )
        }
      >
        {page}
      </ErrorBoundary>
    );

    test('is a problem, whether the page came back or not, and whether React kept the instance or not', async () => {
      for (const works of [true, false]) {
        for (const page of [
          sharing(card, (retry) => standIn('card', retry), works),
          <Boundary spare={standIn('card')} works={works}>
            {card}
          </Boundary>,
        ]) {
          const report = await sweep(page);
          expect(report.problems).toEqual([tell('card')]);
          expect(report.ok).toBe(false);
          expect(rowOf(report, 'card-input')).toMatchObject({
            outcome: 'contained',
            regions: { card: 'down' },
            recovery: { card: 'down' },
            violations: [],
          });
          expect(formatBlastRadius(report)).toContain(
            'card-input      ○     ✓ contained, way back of "card" not checked',
          );
        }
      }
    });

    test('says so of a part beside the crashed one, and not that it is stuck', async () => {
      const report = await sweep(
        sharing(
          <div>
            {card}
            {pay}
          </div>,
          (retry) => (
            <div>
              {retry}
              {standIn('pay')}
            </div>
          ),
        ),
      );
      expect(report.violations).toEqual([]);
      expect(report.problems).toEqual([tell('pay')]);
      expect(rowOf(report, 'card-input').recovery).toEqual({
        card: 'up',
        pay: 'down',
      });
    });

    test('is not vouched for by another part that shares the crash and came back', async () => {
      let tries = 0;
      /** Works on the first visit, and never again: a bug of the page's own. */
      function Billing() {
        const [broken] = useState(() => tries > 0);
        if (broken) throw new Error('a real bug');
        useEffect(() => () => void tries++, []);
        return <Chaos id="widget">billing</Chaos>;
      }
      const report = await sweep(
        <>
          <Boundary>
            <SteadyState id="shipping">
              <Chaos id="widget">shipping</Chaos>
            </SteadyState>
          </Boundary>
          <Boundary spare={standIn('billing')}>
            <SteadyState id="billing">
              <Billing />
            </SteadyState>
          </Boundary>
        </>,
        {
          mount: (element) => {
            tries = 0;
            return render(element);
          },
          recover: () =>
            screen.getAllByText('Try again').forEach((b) => fireEvent.click(b)),
        },
      );
      expect(report.problems).toEqual([tell('billing', 'widget')]);
      expect(rowOf(report, 'widget').recovery).toEqual({
        shipping: 'up',
        billing: 'down',
      });
      expect(report.ok).toBe(false);
    });

    test('is no question when none of that id is up at the end: the part is stuck', async () => {
      function Page() {
        const [asked, setAsked] = useState(false);
        return (
          <ErrorBoundary
            fallback={
              <>
                {!asked && standIn('card')}
                <button onClick={() => setAsked(true)}>Try again</button>
              </>
            }
          >
            {card}
          </ErrorBoundary>
        );
      }
      const report = await sweep(<Page />);
      expect(report.problems).toEqual([]);
      expect(stuck(report)).toEqual([['card-input', 'card']]);
    });

    test('is nothing to a part that survived, or to a crash in `except`', async () => {
      const survived = await sweep(
        <>
          <Boundary spare={standIn('nav')}>{card}</Boundary>
          <SteadyState id="nav">nav</SteadyState>
        </>,
      );
      expect(survived.ok).toBe(true);
      const excepted = await sweep(
        <Boundary spare={standIn('card')}>{card}</Boundary>,
        { except: ['card-input'] },
      );
      expect(excepted.ok).toBe(true);
    });

    test('with an id of its own, the way back is judged as usual', async () => {
      const page = (works: boolean) =>
        sharing(
          <div>
            {card}
            {pay}
          </div>,
          (retry) => (
            <div>
              {standIn('card-by-phone', retry)}
              {standIn('pay-by-phone')}
            </div>
          ),
          works,
        );
      expect((await sweep(page(true))).ok).toBe(true);
      const dead = await sweep(page(false));
      expect(dead.problems).toEqual([]);
      expect(stuck(dead)).toEqual([
        ['card-input', 'card'],
        ['card-input', 'pay'],
      ]);
    });
  });

  test('a recover that throws, rejects or throws no error is a problem in one line, and the sweep goes on', async () => {
    const app = (
      <>
        <Boundary>{card}</Boundary>
        <Boundary>
          <SteadyState id="reviews">
            <Chaos id="reviews">reviews</Chaos>
          </SteadyState>
        </Boundary>
      </>
    );
    const failing: Array<[() => unknown, string]> = [
      [
        () => {
          throw new Error('no button\n\n<body>all of it</body>');
        },
        'Error: no button',
      ],
      [
        () => Promise.reject(new TypeError('\n  too late  \n')),
        'TypeError: too late',
      ],
      [() => Promise.reject('gone'), 'gone'],
    ];
    for (const [fail, line] of failing) {
      const report = await sweep(app, {
        recover: (fault) => (fault === 'card-input' ? fail() : tryAgain()),
      });
      expect(report.problems).toEqual([
        `recover failed after "card-input" crashed: ${line}`,
      ]);
      expect(stuck(report)).toEqual([['card-input', 'card']]);
      expect(rowOf(report, 'reviews').outcome).toBe('contained');
    }
  });

  test('a recover that did its part before it threw: the regions are up, the report is not ok', async () => {
    const report = await sweep(<Boundary>{card}</Boundary>, {
      recover: () => {
        tryAgain();
        throw new Error('and then');
      },
    });
    expect(rowOf(report, 'card-input').outcome).toBe('contained');
    expect(report.problems).toHaveLength(1);
    expect(report.ok).toBe(false);
  });

  test('recover may be async and is given the fault', async () => {
    const asked: string[] = [];
    const report = await sweep(<Checkout remembers />, {
      recover: async (fault) => {
        asked.push(fault);
        // Longer than `quietMs`: a sweep that did not wait for it would fail.
        await new Promise((resolve) => setTimeout(resolve, 80));
        tryAgain();
        await screen.findByText('card');
      },
    });
    expect(asked).toEqual(['card-input']);
    expect(report.ok).toBe(true);
  });

  test('what recover returns is not used: a cancelled click returns false and is still checked', async () => {
    let returned: unknown;
    const report = await sweep(
      <div onClickCapture={(event) => event.preventDefault()}>
        <Boundary works={false}>{card}</Boundary>
      </div>,
      { recover: () => (returned = tryAgain()) },
    );
    expect(returned).toBe(false);
    expect(stuck(report)).toEqual([['card-input', 'card']]);
  });

  test('an error that escapes while recovering is a problem, and the row is not contained', async () => {
    function Page() {
      const [broken, setBroken] = useState(false);
      if (broken) throw new Error('no session');
      return (
        <>
          <Boundary onReset={() => setBroken(true)}>{card}</Boundary>
          <SteadyState id="nav">nav</SteadyState>
        </>
      );
    }
    const report = await sweep(<Page />);
    expect(report.problems).toEqual([
      'While recovering from "card-input", an error escaped every boundary, so the whole page went down: Error: no session',
    ]);
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'violated',
      regions: { card: 'down', nav: 'up' },
      recovery: { card: 'down', nav: 'down' },
    });
    expect(stuck(report)).toEqual([
      ['card-input', 'card'],
      ['card-input', 'nav'],
    ]);
    // It is not taken for the fault itself escaping.
    expect(report.summary.escaped).toBe(0);
  });

  test('an error that escapes while recovering fails the row even with no region to lose', async () => {
    let mounts = 0;
    function Page() {
      const [first] = useState(() => mounts === 1);
      const [broken, setBroken] = useState(false);
      if (broken) throw new Error('no session');
      return (
        <>
          <Boundary onReset={() => setBroken(true)}>
            <Chaos id="card-input">card</Chaos>
          </Boundary>
          {first && <SteadyState id="nav">nav</SteadyState>}
        </>
      );
    }
    const report = await sweep(<Page />, {
      mount: (element) => {
        mounts++;
        return render(element);
      },
    });
    expect(rowOf(report, 'card-input')).toMatchObject({
      outcome: 'violated',
      violations: [],
    });
  });

  test('a part that crashes again while recovering, of its own accord, is stuck', async () => {
    let tries = 0;
    function Field() {
      useChaos({ id: 'card-input' });
      const [broken] = useState(() => tries > 0);
      if (broken) throw new Error('a real bug');
      useEffect(() => () => void tries++, []);
      return <>card</>;
    }
    const report = await sweep(
      <Boundary>
        <SteadyState id="card">
          <Field />
        </SteadyState>
      </Boundary>,
      {
        mount: (element) => {
          tries = 0;
          return render(element);
        },
      },
    );
    expect(report.problems).toEqual([]);
    expect(stuck(report)).toEqual([['card-input', 'card']]);
  });

  test('a page that never settles while recovering is a problem', async () => {
    function Flicker() {
      const [on, setOn] = useState(true);
      useEffect(() => {
        const timer = setInterval(() => act(() => setOn((v) => !v)), 5);
        return () => clearInterval(timer);
      }, []);
      return on ? <Chaos id="flicker" /> : null;
    }
    function Page() {
      const [back, setBack] = useState(false);
      return (
        <>
          <Boundary onReset={() => setBack(true)}>{card}</Boundary>
          {back && <Flicker />}
        </>
      );
    }
    const report = await sweep(<Page />, { quietMs: 60, timeoutMs: 300 });
    expect(report.problems).toEqual([
      'The app was still changing after 300 ms on the way back from "card-input"; raise timeoutMs.',
    ]);
  });

  test('except: the way back is not checked, and the row says so', async () => {
    const recover = vi.fn(tryAgain);
    const report = await sweep(
      <>
        <Boundary button={false}>
          <SteadyState id="promo">
            <Chaos id="promo">promo</Chaos>
          </SteadyState>
        </Boundary>
        <Boundary>{card}</Boundary>
      </>,
      { recover, except: ['promo'] },
    );
    expect(report.ok).toBe(true);
    expect(recover.mock.calls).toEqual([['card-input']]);
    expect(rowOf(report, 'promo').recovery).toBeNull();
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 2 of 2 faults contained, 0 violated, 0 escaped, 0 unreached. OK',
        '',
        'fault \\ region  promo  card',
        'promo           ○      ●     ✓ contained, way back not checked',
        'card-input      ●      ↑     ✓ contained, nothing stuck',
        '',
        '● up   ↑ down, then up again   ○ down, way back not checked   ✗ hypothesis broken   · not reached',
      ].join('\n'),
    );
  });

  test('a typo in `except` is a problem', async () => {
    const typo = await sweep(<Checkout remembers />, { except: ['card'] });
    expect(typo.problems).toEqual([
      'except has "card", which is not a fault of this sweep.',
    ]);
    expect(rowOf(typo, 'card-input').recovery).toEqual({
      card: 'up',
      pay: 'up',
    });
  });

  test('a crash that was not reached, or that escaped, has no way back to check', async () => {
    const recover = vi.fn();
    const report = await sweep(
      <SteadyState id="page">
        <Chaos id="widget">widget</Chaos>
      </SteadyState>,
      { recover, faults: ['missing'], except: ['missing'] },
    );
    expect(recover).not.toHaveBeenCalled();
    expect(report.problems).toEqual([]);
    expect(report.rows.map((r) => [r.fault, r.outcome, r.recovery])).toEqual([
      ['widget', 'escaped', null],
      ['missing', 'unreached', null],
    ]);
    const printed = formatBlastRadius(report);
    expect(printed).toContain('✗ escaped every boundary, way back not checked');
    expect(printed).toMatch(/\? unreached, proves nothing$/m);
  });

  test('two sites that share an id both have to come back', async () => {
    const prices = (
      <>
        {['left', 'right'].map((id) => (
          <Boundary key={id}>
            <SteadyState id={id}>
              <Chaos id="price">{id}</Chaos>
            </SteadyState>
          </Boundary>
        ))}
      </>
    );
    const one = await sweep(prices, {
      recover: () => fireEvent.click(screen.getAllByText('Try again')[0]!),
    });
    expect(stuck(one)).toEqual([['price', 'right']]);
    const both = await sweep(prices, {
      recover: () => screen.getAllByText('Try again').forEach((b) => b.click()),
    });
    expect(both.ok).toBe(true);
  });

  test('a boundary that tries again by itself needs nothing from recover', async () => {
    class Patient extends Component<
      { children?: ReactNode },
      { failed: boolean }
    > {
      override state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      override render() {
        return this.state.failed ? 'one moment' : this.props.children;
      }
    }
    let boundary: Patient | null = null;
    const report = await sweep(
      <Patient ref={(it) => void (boundary = it)}>{card}</Patient>,
      { recover: () => act(() => boundary!.setState({ failed: false })) },
    );
    expect(report.ok).toBe(true);
  });

  test('StrictMode gives the same report', async () => {
    for (const remembers of [true, false]) {
      const plain = await sweep(<Checkout remembers={remembers} />);
      const strict = await sweep(
        <StrictMode>
          <Checkout remembers={remembers} />
        </StrictMode>,
      );
      expect(strict).toEqual(plain);
    }
  });

  test('ending the fault updates nothing by itself, so React does not warn about act', async () => {
    // Testing Library sets this itself only when the test runner has globals.
    const global = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = global.IS_REACT_ACT_ENVIRONMENT;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const forever = new Promise<never>(() => {});
    const Suspends = (): ReactElement => {
      throw forever;
    };
    // The second site's fallback suspends, so React hides that site and keeps
    // it. It is still mounted when the fault ends.
    const Hidden = () => <Chaos id="card-input">hidden</Chaos>;
    const page = (
      <>
        <Boundary>{card}</Boundary>
        <Suspense fallback="loading">
          <ErrorBoundary fallback={<Suspends />}>
            <Hidden />
          </ErrorBoundary>
        </Suspense>
      </>
    );
    try {
      expect((await sweep(page)).ok).toBe(true);
    } finally {
      global.IS_REACT_ACT_ENVIRONMENT = before;
    }
    const warnings = vi
      .mocked(console.error)
      .mock.calls.filter((args) => String(args[0]).includes('act('));
    expect(warnings).toEqual([]);
  });

  test('settle is waited for once more, after recover', async () => {
    const order: string[] = [];
    await sweep(<Checkout remembers />, {
      settle: async () => {
        order.push('settle');
      },
      recover: () => {
        order.push('recover');
        tryAgain();
      },
    });
    expect(order).toEqual(['settle', 'settle', 'settle', 'recover', 'settle']);
  });

  test('runBlastRadius on the same page looks no further than the crash', async () => {
    const report = await runBlastRadius(<Checkout remembers={false} />, {
      mount: (element) => render(element),
    });
    expect(Object.keys(report.rows[0]!)).toEqual([
      'fault',
      'outcome',
      'regions',
      'violations',
      'replay',
    ]);
    expect(formatBlastRadius(report)).toBe(
      [
        'Blast radius: 1 of 1 faults contained, 0 violated, 0 escaped, 0 unreached. OK',
        '',
        'fault \\ region  card  pay',
        'card-input      ○     ○    ✓ contained',
        '',
        '● up   ○ down, allowed   ✗ hypothesis broken   · not reached',
      ].join('\n'),
    );
  });
});

/** `npm run typecheck` is what tests these: each has to compile without a cast. */
describe('types', () => {
  const mount = (element: ReactElement) => render(element);

  test('code from 2.1 that names every kind of violation still compiles', async () => {
    const say = (kind: BlastRadiusReport['violations'][number]['kind']) => {
      switch (kind) {
        case 'spread':
          return 'fell too';
        case 'half-alive':
          return 'should have fallen';
        default: {
          const never: never = kind;
          return never;
        }
      }
    };
    const said: string[] = [];
    const options: BlastRadiusOptions = {
      mount,
      onRow: (row) => said.push(...row.violations.map((v) => say(v.kind))),
    };
    const report = await runBlastRadius(
      <Boundary>
        {card}
        <SteadyState id="ad" />
      </Boundary>,
      options,
    );
    expect(report.violations.map((v) => say(v.kind))).toEqual(['fell too']);
    expect(said).toEqual(['fell too']);
  });

  test('a wrapper declared as `typeof runBlastRadius` passes its arguments on', async () => {
    const inferred: typeof runBlastRadius = async (app, options) =>
      runBlastRadius(app, options);
    const annotated: typeof runBlastRadius = (
      app: ReactElement,
      options: BlastRadiusOptions,
    ): Promise<BlastRadiusReport> => runBlastRadius(app, options);
    for (const run of [inferred, annotated]) {
      expect((await run(<Boundary>{card}</Boundary>, { mount })).ok).toBe(true);
    }
  });

  test('recover may return anything, and both reports can be printed', async () => {
    const report: RecoveryReport = await runRecovery(
      <Boundary works={false}>{card}</Boundary>,
      { mount, recover: () => fireEvent.click(screen.getByText('Try again')) },
    );
    expect(report.violations.map((v) => v.kind)).toEqual(['stuck']);
    expect(formatBlastRadius(report)).toContain('(stuck)');
    // @ts-expect-error: `violations` may be of a kind that this type leaves out.
    const narrow: BlastRadiusReport = report;
    expect(formatBlastRadius(narrow)).toBe(formatBlastRadius(report));
  });
});
