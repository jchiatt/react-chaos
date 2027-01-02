import { cleanup, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Chaos, SteadyState } from '../src';
import {
  formatBadResponses,
  formatBlastRadius,
  runBadResponses,
  runBlastRadius,
  runRecovery,
} from '../src/experiment';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

const mount = (element: Parameters<typeof render>[0]) => render(element);

/** One part comes back by its button, the other has no boundary of its own. */
const shop = (
  <ErrorBoundary fallback={<p>sorry</p>}>
    <SteadyState id="list">
      <Chaos id="list">list</Chaos>
    </SteadyState>
    <SteadyState id="cart">
      <ErrorBoundary
        fallbackRender={({ resetErrorBoundary }) => (
          <button onClick={resetErrorBoundary}>Try again</button>
        )}
      >
        <Chaos id="cart">cart</Chaos>
      </ErrorBoundary>
    </SteadyState>
  </ErrorBoundary>
);

function Restless() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTurn((value) => value + 1), 5);
    return () => clearInterval(timer);
  }, []);
  return <SteadyState key={turn} id="restless" />;
}

let answer: string | null;
function Orders({ served }: { served: () => void }) {
  const [orders, setOrders] = useState<string | null>('Loading');
  useEffect(() => {
    setTimeout(() => {
      if (answer === null) served();
      setOrders(answer);
    }, 40);
  }, [served]);
  return <SteadyState id="orders">{orders}</SteadyState>;
}

const restless = 'a page that never rests';
/** What each function prints of a page with a fault, or of one that never rests. */
const runs = {
  runBlastRadius: async () =>
    formatBlastRadius(await runBlastRadius(shop, { mount, quietMs: 20 })),
  runRecovery: async () =>
    formatBlastRadius(
      await runRecovery(shop, {
        mount,
        quietMs: 20,
        recover: () => screen.queryByRole('button')?.click(),
      }),
    ),
  [restless]: async () =>
    formatBlastRadius(
      await runBlastRadius(<Restless />, { mount, timeoutMs: 100 }),
    ),
  runBadResponses: async () => {
    answer = 'A rug';
    let serve = () => {};
    return formatBadResponses(
      await runBadResponses(<Orders served={() => serve()} />, {
        mount,
        quietMs: 20,
        ready: () => screen.findByText('A rug'),
        responses: {
          'no orders': (served) => {
            answer = null;
            serve = () => void served();
          },
        },
        reset: () => void (answer = 'A rug'),
      }),
    );
  },
};

describe.each(Object.entries(runs))('%s', (name, run) => {
  test.each([
    ['the date', () => vi.setSystemTime('2027-01-02')],
    // As with Jest, whose fake timers leave real only what is named.
    [
      'the date and `performance`',
      () => vi.useFakeTimers({ toFake: ['Date', 'performance'] }),
    ],
  ])('says the same in a test that holds still %s', async (_, hold) => {
    const expected = await run();
    cleanup();
    hold();
    expect(await run()).toBe(expected);
  });

  test('says the same in a test that moves the date on meanwhile', async () => {
    const expected = await run();
    cleanup();
    const hour = 3_600_000;
    vi.setSystemTime('2027-01-02');
    const timer = setInterval(() => vi.setSystemTime(Date.now() + hour), 5);
    try {
      expect(await run()).toBe(expected);
    } finally {
      clearInterval(timer);
    }
  });

  // React draws this page in real time, so by hand it is another page.
  test.skipIf(name === restless)(
    'says the same when the test moves the date and the timers by hand',
    async () => {
      const expected = await run();
      cleanup();
      // What Vitest 1 and 2 fake by default: `performance` stays real.
      vi.useFakeTimers({
        toFake: [
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
          'Date',
        ],
      });
      let said: string | undefined;
      void run().then((text) => (said = text));
      await vi.advanceTimersByTimeAsync(3000);
      expect(said).toBe(expected);
    },
  );
});
