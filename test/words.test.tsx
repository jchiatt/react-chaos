/**
 * `formatWords` (issue 112): what people read under each bad response, for an
 * inline snapshot. It judges nothing.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SteadyState } from '../src';
import {
  formatBadResponses,
  formatWords,
  runBadResponses,
  type BadResponsesOptions,
  type BadResponsesReport,
  type ServeResponse,
} from '../src/experiment';
import { EXPECTED, printed } from './words.page';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  answer = undefined;
  cleanup();
  vi.restoreAllMocks();
});

/** What the server says in place of `ok`. */
let answer: (() => unknown) | undefined;
const says =
  (data: unknown): ServeResponse =>
  (served) => {
    answer = () => served(data);
  };
const never: ServeResponse = (served) => {
  answer = () => served(new Promise(() => {}));
};

function Loaded({ show }: { show: (data: unknown) => ReactNode }) {
  const [state, setState] = useState<{ data: unknown }>();
  useEffect(() => {
    void Promise.resolve(answer ? answer() : 'ok').then((data) =>
      setState({ data }),
    );
  }, []);
  return <>{state ? show(state.data) : 'Loading'}</>;
}

const sweep = (
  app: ReactElement,
  responses: BadResponsesOptions['responses'],
  options: Partial<BadResponsesOptions> = {},
) =>
  runBadResponses(app, {
    mount: (element) => render(element),
    ready: () => screen.findByText(/ok/),
    reset: () => {
      answer = undefined;
    },
    quietMs: 20,
    timeoutMs: 200,
    responses,
    ...options,
  });

/** A page whose one part shows `show(data)`, which is 'ok' as a rule. */
const page = (show: (data: unknown) => ReactNode, beside?: ReactNode) => (
  <>
    <h1>Kiln</h1>
    <SteadyState id="orders">
      <Loaded show={show} />
    </SteadyState>
    {beside}
  </>
);

test('reads as a person does, in jsdom as in a real browser', async () => {
  expect(await printed()).toBe(EXPECTED);
});

test('a wrong message, a wrong word, and a response that nobody is told of', async () => {
  const app = page((data) =>
    data === 'name' ? (
      <p>Last order: undefined</p>
    ) : data === 'unused' ? (
      <p>Last order: ok</p>
    ) : data === 'ok' ? (
      <p>Last order: ok</p>
    ) : (
      <>
        <h2>Your orders</h2>
        <p>You have no orders yet</p>
      </>
    ),
  );
  const report = await sweep(app, {
    'orders fail': says(null),
    'name is missing': says('name'),
    'something else fails': says('unused'),
    'no answer': never,
  });
  expect(report.ok, formatBadResponses(report)).toBe(true);
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      orders: "Your orders / You have no orders yet"

    name is missing
      orders: "Last order: undefined"

    something else fails
      No word is different: nobody is told.

    no answer
      orders: "Loading"
    "
  `);
  // A report that somebody compares or keeps is the same as without them.
  expect(Object.keys(report.rows[0]!)).not.toContain('words');
  expect(report.rows.map(({ words }) => words)).toEqual([
    [
      {
        region: 'orders',
        text: 'Your orders\nYou have no orders yet',
        normally: 'Last order: ok',
      },
    ],
    [
      {
        region: 'orders',
        text: 'Last order: undefined',
        normally: 'Last order: ok',
      },
    ],
    [],
    [{ region: 'orders', text: 'Loading', normally: 'Last order: ok' }],
  ]);
});

describe('on a long page', () => {
  const lines = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => (
      <p key={i}>Line {from + i}</p>
    ));

  test('only what is new is shown, after the line before it', async () => {
    const report = await sweep(
      page((data) => (
        <>
          {lines(1, 30)}
          <h2>Visits</h2>
          <p>{data === 'ok' ? '12 ok' : '0'}</p>
          {lines(31, 60)}
          <h2>Orders</h2>
          <p>{data === 'ok' ? '3' : '0'}</p>
          <h2>Returns</h2>
          <p>0</p>
        </>
      )),
      { 'numbers fail': says(null) },
    );
    expect(formatWords(report)).toMatchInlineSnapshot(`
      "
      numbers fail
        orders: "… Visits / 0 … Orders / 0 …"
      "
    `);
  });

  test('what went away elsewhere is told beside what is new', async () => {
    const report = await sweep(
      page((data) => (
        <>
          {data === 'ok' && <p>Review 1 ok</p>}
          <p>Review 2</p>
          <p>Review 3</p>
          {data !== 'ok' && <p>Could not refresh</p>}
        </>
      )),
      { 'reviews fail': says(null) },
    );
    expect(formatWords(report)).toMatchInlineSnapshot(`
      "
      reviews fail
        orders: "… Review 3 / Could not refresh", and this is gone: "Review 1 ok"
      "
    `);
  });

  test('if nothing is new, it says what is gone', async () => {
    const report = await sweep(
      page(
        (data) => (data === 'ok' ? <p>ok</p> : <p>Sorry</p>),
        <Loaded show={(data) => data === 'ok' && lines(1, 5)} />,
      ),
      { 'everything fails': says(null) },
    );
    expect(formatWords(report)).toMatchInlineSnapshot(`
      "
      everything fails
        orders: "Sorry"
        the rest of the page: nothing new, but this is gone: "Line 1 / Line 2 / Line 3" and 2 more lines
      "
    `);
  });
});

test('words that only stand in other lines are not new', async () => {
  const report = await sweep(
    <>
      <SteadyState id="orders">
        <Loaded show={(data) => (data === 'ok' ? 'ok' : 'Sorry')} />
      </SteadyState>
      <span>Left</span>
      <Loaded show={(data) => data === 'ok' && <div />} />
      <span>Right</span>
    </>,
    { 'orders fail': says(null) },
  );
  expect(report.rows[0]!.words!.map(({ region }) => region)).toEqual([
    'orders',
    null,
  ]);
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      orders: "Sorry"
    "
  `);
});

test('a part that is gone, hidden, blank, loading, or without words', async () => {
  const Strict = () => (
    <Loaded
      show={(data) => {
        if (data !== 'ok') throw new Error('no orders');
        return 'ok';
      }}
    />
  );
  const part = (id: string, otherwise: ReactNode) => (
    <SteadyState id={id}>
      <Loaded show={(data) => (data === 'ok' ? <p>{id}</p> : otherwise)} />
    </SteadyState>
  );
  const report = await sweep(
    <>
      <ErrorBoundary fallback={<p>Your orders are not available.</p>}>
        <SteadyState id="orders">
          <Strict />
        </SteadyState>
        <SteadyState id="returns">Returns</SteadyState>
      </ErrorBoundary>
      <Loaded
        show={(data) => (
          <div hidden={data !== 'ok'}>
            <SteadyState id="hidden">Hidden</SteadyState>
          </div>
        )}
      />
      {part('blank', null)}
      <SteadyState id="chart">
        <Loaded show={(data) => data === 'ok' && <canvas />} />
      </SteadyState>
      {part('skeleton', <div aria-busy="true" />)}
      {part('picture', <img src="data:," />)}
      {part('message', <p>Sorry</p>)}
      {part('same message', <p>Sorry</p>)}
      <Loaded
        show={(data) =>
          data !== 'ok' && <SteadyState id="new">Help is near</SteadyState>
        }
      />
    </>,
    { 'orders fail': says(null) },
  );
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      orders, returns, hidden: gone from the page
      blank, chart: blank, with nothing to see
      skeleton: "[loading]"
      picture: "[no words]"
      message, same message: "Sorry"
      new: "Help is near"
      the rest of the page: "Your orders are not available."
    "
  `);
});

test('a page that crashed, and a response that was not tried', async () => {
  const report = await sweep(
    page((data) => {
      if (data === null) throw new Error('no orders');
      return 'ok';
    }),
    { 'orders are null': says(null), 'nobody asks': () => {} },
  );
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders are null
      Nobody can read anything: an error took the whole page down.

    nobody asks
      Nothing is known: this response was not really tried. formatBadResponses(report) says why.
    "
  `);

  const none = await sweep(
    <SteadyState id="orders">ok</SteadyState>,
    { any: says(null) },
    { ready: () => Promise.reject(new Error('not there')) },
  );
  expect(formatWords(none)).toMatchInlineSnapshot(`
    "
    No bad response was tried. formatBadResponses(report) says why.
    "
  `);
});

test('a test that has a problem says so first', async () => {
  const report = await sweep(
    page((data) => (data === 'ok' ? 'ok' : 'Sorry')),
    { 'orders fail': { serve: says(null), mayFall: ['odrers'] } },
  );
  expect(report.problems).toHaveLength(1);
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    ! Something went wrong in this test, so these may not be the right words. formatBadResponses(report) says why.

    orders fail
      orders: "Sorry"
    "
  `);
});

test('a toast in a portal is read, and not one from before', async () => {
  document.body.insertAdjacentHTML('beforeend', '<div>An old toast</div>');
  const report = await sweep(
    page((data) =>
      data === 'ok' ? (
        'ok'
      ) : (
        <>ok{createPortal(<p>Could not load your orders</p>, document.body)}</>
      ),
    ),
    { 'orders fail': says(null) },
  );
  document.body.lastElementChild!.remove();
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      the rest of the page: "Kiln / Could not load your orders"
    "
  `);
});

test('a date that the test holds still reads the same each time', async () => {
  vi.setSystemTime(new Date('2027-01-02T12:00:00Z'));
  try {
    const report = await sweep(
      page((data) => (
        <p>
          {data === 'ok' ? 'ok' : 'Sorry'}, {new Date().toISOString()}
        </p>
      )),
      { 'orders fail': says(null) },
    );
    expect(formatWords(report)).toMatchInlineSnapshot(`
      "
      orders fail
        orders: "Sorry, 2027-01-02T12:00:00.000Z"
      "
    `);
  } finally {
    vi.useRealTimers();
  }
});

test('any text can stand in an inline snapshot', async () => {
  const text =
    'He said "no" and `rm -rf` ${HOME} C:\\new \u2067لا توجد طلبات\u2069 注文はまだありません。 👩‍👩‍👧 1\u202f000\u00a0€';
  const report = await sweep(
    page((data) => (data === 'ok' ? 'ok' : text)),
    { 'orders fail': says(null) },
  );
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      orders: "He said "no" and \`rm -rf\` \${HOME} C:\\new لا توجد طلبات 注文はまだありません。 👩‍👩‍👧 1 000 €"
    "
  `);
});

test('a report made by hand needs no words', () => {
  const report: BadResponsesReport = {
    ok: true,
    regions: [{ id: 'orders', requires: [] }],
    problems: [],
    rows: [
      {
        response: 'orders fail',
        outcome: 'held',
        regions: { orders: 'up' },
        changed: true,
        unchanged: [],
        kept: [],
        findings: [],
      },
    ],
    findings: [],
    summary: { responses: 1, held: 1, broken: 0, escaped: 0, unreached: 0 },
  };
  expect(formatBadResponses(report)).toContain('✓ held');
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      The words are not in this copy. Give formatWords the report that runBadResponses made.
    "
  `);
});
