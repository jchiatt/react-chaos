/**
 * `runBadResponses` (issue 57): one bad response at a time, each to a page
 * mounted anew. Every region that had content with the normal responses has to
 * have some with each bad one.
 */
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
import { createPortal } from 'react-dom';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Chaos, SteadyState } from '../src';
import {
  formatBadResponses,
  formatBlastRadius,
  runBadResponses,
  runBlastRadius,
  runRecovery,
  type BadResponsesOptions,
  type BadResponsesReport,
  type BlastRadiusReport,
  type RecoveryReport,
  type Served,
  type ServeResponse,
} from '../src/experiment';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  api.reset();
  cleanup();
  vi.restoreAllMocks();
});

type Profile = { name?: string | null } | null | undefined;

/** The server: what it answers to each path, until a test says otherwise. */
const api = {
  normal: {
    '/me': async (): Promise<unknown> => ({ name: 'Ada' }),
    '/orders': async (): Promise<unknown> => ['Lamp'],
  } as Record<string, () => Promise<unknown>>,
  now: {} as Record<string, () => Promise<unknown>>,
  use(path: string, answer: () => Promise<unknown>) {
    this.now[path] = answer;
  },
  reset() {
    this.now = {};
  },
  get: (path: string) => (api.now[path] ?? api.normal[path]!)(),
};

/** Answers `path` with `data`. */
const sends =
  (data: unknown, path = '/me'): ServeResponse =>
  (served) =>
    api.use(path, async () => served(data));
const fails =
  (path = '/me'): ServeResponse =>
  (served) =>
    api.use(path, async () => {
      served();
      throw new Error('500');
    });
const never =
  (path = '/me'): ServeResponse =>
  (served) =>
    api.use(path, () => served(new Promise(() => {})));
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Answer<T> = { data?: T; error?: boolean; loading: boolean };
function useGet<T>(path: string): Answer<T> {
  const [answer, setAnswer] = useState<Answer<T>>({ loading: true });
  useEffect(() => {
    let on = true;
    api.get(path).then(
      (data) => on && setAnswer({ data: data as T, loading: false }),
      () => on && setAnswer({ error: true, loading: false }),
    );
    return () => {
      on = false;
    };
  }, [path]);
  return answer;
}

const ada = () => screen.findByText(/Ada/);

const sweep = (
  app: ReactElement | (() => ReactElement),
  responses: BadResponsesOptions['responses'],
  options: Partial<BadResponsesOptions> = {},
) =>
  runBadResponses(app, {
    mount: (element) => render(element),
    ready: ada,
    reset: () => api.reset(),
    quietMs: 20,
    responses,
    ...options,
  });

const kinds = (report: BadResponsesReport) =>
  report.findings.map(({ response, region, kind }) => [response, region, kind]);
const outcomes = (report: BadResponsesReport) =>
  report.rows.map(({ outcome }) => outcome);

/** The page of the issue: a header, and a dashboard that needs the profile. */
function Dashboard({
  show,
}: {
  show: (answer: Answer<Profile>) => ReactNode;
}): ReactElement {
  return <>{show(useGet<Profile>('/me'))}</>;
}
const page = (
  show: (answer: Answer<Profile>) => ReactNode,
  beside: ReactNode = <h1>Kiln</h1>,
) => (
  <>
    {beside}
    <SteadyState id="dashboard">
      <Dashboard show={show} />
    </SteadyState>
  </>
);
const name = ({ data }: Answer<Profile>) => data?.name && <p>{data.name}</p>;
/** Shows nothing without a name. */
const blankly = (answer: Answer<Profile>) =>
  answer.loading ? 'Loading' : name(answer);
const careful = (answer: Answer<Profile>) =>
  answer.loading ? 'Loading' : name(answer) || <p>Profile unavailable</p>;

describe('what a bad response does to a part', () => {
  test('a dashboard that returns null for a null profile is blank', async () => {
    const report = await sweep(page(blankly), {
      'profile is null': sends(null),
    });
    expect(report).toEqual({
      ok: false,
      regions: [{ id: 'dashboard', requires: [] }],
      problems: [],
      rows: [
        {
          response: 'profile is null',
          outcome: 'broken',
          regions: { dashboard: 'blank' },
          changed: true,
          unchanged: [],
          kept: [],
          findings: report.findings,
        },
      ],
      findings: [
        {
          response: 'profile is null',
          region: 'dashboard',
          kind: 'blank',
          message:
            '"dashboard" is on the page with nothing to see in it. Say there what is wrong. If it is a skeleton that waits, give it aria-busy="true".',
        },
      ],
      summary: { responses: 1, held: 0, broken: 1, escaped: 0, unreached: 0 },
    });
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });

  test('a missing field and a failed request are blank too', async () => {
    const report = await sweep(page(blankly), {
      'name is missing': sends({}),
      'name is null': sends({ name: null }),
      'profile fails': fails(),
    });
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([
      ['name is missing', 'dashboard', 'blank'],
      ['name is null', 'dashboard', 'blank'],
      ['profile fails', 'dashboard', 'blank'],
    ]);
  });

  test('a message in place of the data holds', async () => {
    const report = await sweep(page(careful), {
      'profile is null': sends(null),
      'name is missing': sends({}),
      'profile fails': fails(),
    });
    expect(report.ok, formatBadResponses(report)).toBe(true);
    expect(report.rows.map((row) => row.changed)).toEqual([true, true, true]);
  });

  test.each([
    ['a text spinner', <p>Loading</p>, 'up'],
    ['a skeleton without text', <div className="bone" />, 'blank'],
    [
      'the same skeleton with aria-busy',
      <div aria-busy="true">
        <div className="bone" aria-hidden="true" />
      </div>,
      'up',
    ],
    ['a progress bar', <progress />, 'up'],
    ['a drawing that says it waits', <svg aria-busy="true" />, 'up'],
    ['an empty status', <div role="status" />, 'blank'],
  ])(
    'a request that is never answered: %s',
    async (_name, waiting, expected) => {
      const report = await sweep(
        page((answer) => (answer.loading ? waiting : name(answer))),
        { 'profile never comes': never() },
        { timeoutMs: 200 },
      );
      expect(report.problems).toEqual([]);
      expect(report.rows[0]).toMatchObject({
        regions: { dashboard: expected },
        changed: false,
        unchanged: expected === 'up' ? ['dashboard'] : [],
      });
      expect(report.ok).toBe(expected === 'up');
    },
  );

  test('a whole page that is empty is a finding of its own', async () => {
    const report = await sweep(
      page(name, null),
      { 'profile is null': { serve: sends(null), mayFall: ['dashboard'] } },
      {},
    );
    expect(kinds(report)).toEqual([
      ['profile is null', 'dashboard', 'blank'],
      ['profile is null', null, 'empty'],
    ]);

    function Gone() {
      const { data } = useGet<Profile>('/me');
      return data ? <SteadyState id="all">{data.name}</SteadyState> : null;
    }
    const none = await sweep(
      <Gone />,
      { 'profile is null': { serve: sends(null), mayFall: ['all'] } },
      { timeoutMs: 200 },
    );
    expect(kinds(none)).toEqual([['profile is null', null, 'empty']]);
  });
});

test('a page that is hidden as a whole is empty, whatever mayFall allows', async () => {
  const report = await sweep(
    <Dashboard
      show={({ data, loading }) => (
        <main hidden={!loading && !data}>
          <SteadyState id="dashboard">{data?.name ?? 'text'}</SteadyState>
        </main>
      )}
    />,
    { 'profile is null': { serve: sends(null), mayFall: ['dashboard'] } },
  );
  expect(kinds(report)).toEqual([['profile is null', null, 'empty']]);
});

describe('a part that is gone', () => {
  const Strict = ({ data, loading, error }: Answer<Profile>) => {
    if (loading) return 'Loading';
    if (error) throw new Error('no profile');
    return <p>{data!.name!.toUpperCase()}</p>;
  };
  const guarded = (fallback: ReactNode = <p>Sorry</p>) => (
    <>
      <h1>Kiln</h1>
      <ErrorBoundary fallback={fallback}>
        <SteadyState id="dashboard">
          <Dashboard show={Strict} />
        </SteadyState>
      </ErrorBoundary>
    </>
  );
  const ready = () => screen.findByText('ADA');

  test('replaced by a fallback: a finding, unless mayFall allows it', async () => {
    const report = await sweep(
      guarded(),
      {
        'profile is null': sends(null),
        'profile fails': { serve: fails(), mayFall: ['dashboard'] },
      },
      { ready },
    );
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'gone']]);
    expect(report.findings[0]!.message).toBe(
      '"dashboard" is gone from the page. If a fallback rightly stands in its place, of an error boundary or of a <Suspense> that waits, list it in mayFall. If nothing does, as with {data && <SteadyState>}, say there what is wrong, inside the <SteadyState>.',
    );
    expect(report.rows[1]).toMatchObject({
      outcome: 'held',
      regions: { dashboard: 'gone' },
    });
  });

  test('{profile && <SteadyState>} vanishes: a finding', async () => {
    function Page() {
      const { data } = useGet<Profile>('/me');
      return (
        <>
          <h1>Kiln</h1>
          {data && <SteadyState id="dashboard">{data.name}</SteadyState>}
        </>
      );
    }
    const report = await sweep(
      <Page />,
      { 'profile is null': sends(null) },
      { timeoutMs: 200 },
    );
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'gone']]);
  });

  test('a stand-in with the same id is content in its place', async () => {
    const report = await sweep(
      guarded(<SteadyState id="dashboard">Sorry</SteadyState>),
      { 'profile is null': sends(null) },
      { ready },
    );
    expect(report.ok).toBe(true);
  });

  test('blank although it is listed is still a finding', async () => {
    const report = await sweep(page(name), {
      'profile is null': { serve: sends(null), mayFall: ['dashboard'] },
    });
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
  });

  test('a typo in mayFall is a problem', async () => {
    const report = await sweep(page(careful), {
      'profile is null': { serve: sends(null), mayFall: ['dashbord'] },
    });
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      'mayFall of "profile is null" has "dashbord", which is not a region of the page with its normal responses.',
    ]);
    expect(outcomes(report)).toEqual(['held']);
  });

  test('what sits in it or requires it may fall too, and is half-alive when it stays', async () => {
    function Shop({ remembers }: { remembers: boolean }) {
      const [works, setWorks] = useState(true);
      return (
        <>
          <h1>Kiln</h1>
          <ErrorBoundary
            fallback={<p>Sorry</p>}
            onError={() => setWorks(false)}
          >
            <SteadyState id="account">
              <SteadyState id="name">
                <Dashboard show={Strict} />
              </SteadyState>
            </SteadyState>
          </ErrorBoundary>
          {(works || !remembers) && (
            <SteadyState id="pay" requires={['name']}>
              <button>Pay</button>
            </SteadyState>
          )}
        </>
      );
    }
    const responses = {
      allowed: { serve: sends(null), mayFall: ['account'] },
      'not allowed': sends(null),
    };
    const right = await sweep(<Shop remembers />, responses, { ready });
    expect(right.rows[0]).toMatchObject({
      outcome: 'held',
      regions: { account: 'gone', name: 'gone', pay: 'gone' },
    });
    // Reported once, at its source.
    expect(kinds(right)).toEqual([['not allowed', 'account', 'gone']]);

    const wrong = await sweep(<Shop remembers={false} />, responses, { ready });
    expect(kinds(wrong)).toEqual([
      ['allowed', 'pay', 'half-alive'],
      ['not allowed', 'account', 'gone'],
      ['not allowed', 'pay', 'half-alive'],
    ]);
    expect(wrong.findings[0]!.message).toBe(
      '"pay" is still up while "name", which it requires, is gone.',
    );
  });

  test('two lost parts that require each other are both reported', async () => {
    function Page() {
      const { data } = useGet<Profile>('/me');
      const [seen, setSeen] = useState(true);
      useEffect(() => {
        if (data === null) setSeen(false);
      }, [data]);
      return (
        <>
          <h1>{data?.name ?? 'Kiln'}</h1>
          {seen && (
            <>
              <SteadyState id="a" requires={['b']}>
                a
              </SteadyState>
              <SteadyState id="b" requires={['a']}>
                b
              </SteadyState>
            </>
          )}
        </>
      );
    }
    const report = await sweep(<Page />, { 'profile is null': sends(null) });
    expect(report.findings.map(({ region }) => region)).toEqual(['a', 'b']);
  });

  test('available={false} counts as gone', async () => {
    function Page() {
      const { data, loading } = useGet<Profile>('/me');
      return (
        <SteadyState id="pay" available={loading || data !== null}>
          <button>Pay {data?.name}</button>
        </SteadyState>
      );
    }
    const report = await sweep(<Page />, {
      'not allowed': sends(null),
      allowed: { serve: sends(null), mayFall: ['pay'] },
    });
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([['not allowed', 'pay', 'gone']]);
    expect(report.findings[0]!.message).toMatch(
      /^"pay" is out of use \(available=\{false\}\)\./,
    );
  });

  test('hidden from outside is gone, hidden from inside is blank', async () => {
    const report = await sweep(
      <Dashboard
        show={({ data, loading }) => {
          const hidden = !loading && !data;
          return (
            <>
              <h1>Kiln</h1>
              <div hidden={hidden}>
                <SteadyState id="outside">{data?.name ?? 'wait'}</SteadyState>
              </div>
              <SteadyState id="inside">
                <div style={{ display: hidden ? 'none' : undefined }}>text</div>
              </SteadyState>
            </>
          );
        }}
      />,
      { 'profile is null': sends(null) },
    );
    expect(kinds(report)).toEqual([
      ['profile is null', 'outside', 'gone'],
      ['profile is null', 'inside', 'blank'],
    ]);
    expect(report.findings[0]!.message).toMatch(
      /^"outside" is hidden by something around it\./,
    );
  });

  test('an error that escapes every boundary', async () => {
    const report = await sweep(
      page(Strict),
      { 'profile is null': { serve: sends(null), mayFall: ['dashboard'] } },
      { ready },
    );
    expect(outcomes(report)).toEqual(['escaped']);
    expect(kinds(report)).toEqual([['profile is null', null, 'escaped']]);
    expect(report.findings[0]!.message).toMatch(
      /^No error boundary caught this, so the whole page went down: TypeError: /,
    );
  });
});

describe('Suspense', () => {
  /** Reads a promise as a data library does, on React 18 too. */
  function read<T>(promise: Promise<T> & { value?: T; error?: unknown }): T {
    if ('value' in promise) return promise.value!;
    if ('error' in promise) throw promise.error;
    throw promise.then(
      (value) => void (promise.value = value),
      (error: unknown) => void (promise.error = error),
    );
  }
  /** Asks while it renders, as a data library with a cache does. */
  function reader() {
    const cache = new Map<string, Promise<unknown>>();
    return function Read({ path, tag }: { path: string; tag: string }) {
      let asked = cache.get(path);
      if (!asked) cache.set(path, (asked = api.get(path)));
      const data = read(asked) as Profile;
      return data && <p>{`${tag}${data.name}`}</p>;
    };
  }

  test('its fallback stands for a part inside it: gone, and may be allowed', async () => {
    const app = () => {
      const Read = reader();
      return (
        <Suspense fallback={<p>Loading</p>}>
          <SteadyState id="profile">
            <Read path="/me" tag="" />
          </SteadyState>
        </Suspense>
      );
    };
    const report = await sweep(
      app,
      {
        'not allowed': never(),
        allowed: { serve: never(), mayFall: ['profile'] },
      },
      { timeoutMs: 200 },
    );
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([['not allowed', 'profile', 'gone']]);
    expect(report.rows[1]).toMatchObject({ outcome: 'held', changed: false });
  });

  test('a part that React hides because the boundary waits again is gone', async () => {
    const app = () => {
      const Read = reader();
      function Later() {
        const { data } = useGet<Profile>('/me');
        return data ? <Read path="/orders-of-me" tag="orders of " /> : 'wait';
      }
      return (
        <Suspense fallback={<p>Loading</p>}>
          <SteadyState id="profile">
            <h2>Profile</h2>
            <Later />
          </SteadyState>
        </Suspense>
      );
    };
    api.normal['/orders-of-me'] = async () => ({ name: 'Ada' });
    const report = await sweep(
      app,
      { 'orders never come': never('/orders-of-me') },
      { timeoutMs: 500, ready: () => screen.findByText('orders of Ada') },
    );
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([['orders never come', 'profile', 'gone']]);
    expect(report.findings[0]!.message).toContain('a <Suspense> that waits');
  });

  test('a page that asks while it renders is not judged with its fallback up', async () => {
    // React keeps a fallback up for hundreds of milliseconds, far over quietMs.
    const app = () => {
      const Read = reader();
      return (
        <>
          <h1>Kiln</h1>
          <SteadyState id="profile">
            <Suspense fallback={<p>Loading</p>}>
              <Read path="/me" tag="" />
            </Suspense>
          </SteadyState>
        </>
      );
    };
    const report = await sweep(app, { 'profile is null': sends(null) });
    expect(kinds(report)).toEqual([['profile is null', 'profile', 'blank']]);
  });
});

describe('proof that the response was served', () => {
  test('one that nobody asks for is unreached', async () => {
    const report = await sweep(
      page(careful),
      { 'orders fail': fails('/orders'), 'profile is null': sends(null) },
      { timeoutMs: 200 },
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0]).toEqual({
      response: 'orders fail',
      outcome: 'unreached',
      regions: {},
      changed: false,
      unchanged: [],
      kept: [],
      findings: [],
    });
    expect(outcomes(report)).toEqual(['unreached', 'held']);
    expect(report.problems).toEqual([
      '"orders fail" was never served: the page did not ask for it within 200 ms. Either served is not called where the response is sent, or the request is another one, or a cache made outside the app kept the normal response. For a cache, pass the app as a function that makes a new one, or clear it in reset.',
    ]);
  });

  test('served called while setting up proves nothing', async () => {
    const report = await sweep(
      page(careful),
      {
        'profile is null': (served) => {
          served();
          api.use('/me', async () => null);
        },
      },
      { timeoutMs: 100 },
    );
    expect(outcomes(report)).toEqual(['unreached']);
    expect(report.problems[0]).toMatch(/called served while it was set up/);
  });

  /** A client that keeps answers, and asks again behind them if told to. */
  class Client {
    kept = new Map<string, unknown>();
    constructor(readonly refetch = false) {}
  }
  function Cached({ client }: { client: Client }) {
    const [, setCount] = useState(0);
    const kept = client.kept.get('/me') as Profile;
    useEffect(() => {
      if (client.kept.has('/me') && !client.refetch) return;
      api.get('/me').then(
        (data) => {
          client.kept.set('/me', data);
          setCount((n) => n + 1);
        },
        () => client.kept.has('/me') || client.kept.set('/me', null),
      );
    }, [client]);
    return (
      <>
        <h1>Kiln</h1>
        <SteadyState id="profile">
          {client.kept.has('/me') ? kept?.name : 'Loading'}
        </SteadyState>
      </>
    );
  }

  test('a cache made outside the app hides the bad response: unreached', async () => {
    const client = new Client();
    const report = await sweep(
      <Cached client={client} />,
      { 'profile is null': sends(null) },
      { timeoutMs: 100 },
    );
    expect(outcomes(report)).toEqual(['unreached']);
    expect(report.problems[0]).toMatch(/a cache made outside the app/);
  });

  test('so does one that asks again behind the kept answer, though it is served', async () => {
    const client = new Client(true);
    const report = await sweep(
      <Cached client={client} />,
      { 'profile fails': fails() },
      { timeoutMs: 100 },
    );
    expect(outcomes(report)).toEqual(['unreached']);
    expect(report.problems).toEqual([
      '"profile fails" was served, but the page looked from the start as it does with its normal responses, and nothing changed. "profile" had to load the first time. Either a cache made outside the app kept the data: pass the app as a function that makes a new one, or clear it in reset. Or a part only had to load its code, as with React.lazy: load that before the sweep. If the page is right to look like this, say so in the ready of this response.',
    ]);

    // A page that rightly goes on showing old data says so in ready.
    const settled = await sweep(
      <Cached client={new Client(true)} />,
      { 'profile fails': { serve: fails(), ready: ada } },
      { timeoutMs: 100 },
    );
    expect(settled.ok).toBe(true);
    expect(settled.rows[0]).toMatchObject({
      outcome: 'held',
      changed: false,
      kept: ['profile'],
    });
  });

  test('a function that makes a new client, or a reset that clears it, finds the blank part', async () => {
    const fresh = await sweep(() => <Cached client={new Client()} />, {
      'profile is null': sends(null),
    });
    expect(kinds(fresh)).toEqual([['profile is null', 'profile', 'blank']]);

    const client = new Client();
    const cleared = await sweep(
      <Cached client={client} />,
      { 'profile is null': sends(null) },
      {
        reset: () => {
          api.reset();
          client.kept.clear();
        },
      },
    );
    expect(kinds(cleared)).toEqual([['profile is null', 'profile', 'blank']]);
  });

  test('a kept answer is noted when another part did change', async () => {
    const client = new Client(true);
    api.normal['/orders'] = async () => {
      await after(30);
      return ['Lamp'];
    };
    function Orders() {
      const { data } = useGet<string[]>('/orders');
      return <SteadyState id="orders">{data?.join() ?? 'Loading'}</SteadyState>;
    }
    const report = await sweep(
      <>
        <Cached client={client} />
        <Orders />
      </>,
      { 'profile fails': fails() },
      { ready: () => ada().then(() => screen.findByText(/Lamp/)) },
    );
    expect(report.problems).toEqual([]);
    expect(report.rows[0]).toMatchObject({ changed: true, kept: ['profile'] });
    expect(formatBadResponses(report)).toContain(
      '✓ held, "profile" there from the start, as if kept\n',
    );
  });

  /** A page whose footer loads its code, and that reports the visit. */
  function lazyPage() {
    const load = async () => ({ default: () => <p>About Kiln</p> });
    const Footer = lazy(load);
    api.normal['/visit'] = async () => null;
    function Visit() {
      useGet('/visit');
      return null;
    }
    return (
      <>
        <SteadyState id="home">Ada</SteadyState>
        <SteadyState id="footer">
          <Suspense fallback="Loading">
            <Footer />
          </Suspense>
        </SteadyState>
        <Visit />
      </>
    );
  }
  const footer = () => screen.findByText('About Kiln');

  test('a part that loads its code once looks like a kept answer: the message says so', async () => {
    const bad = { 'visit fails': fails('/visit') };
    const options = { ready: footer, timeoutMs: 100 };
    const red = await sweep(lazyPage(), bad, options);
    expect(outcomes(red)).toEqual(['unreached']);
    expect(red.problems[0]).toContain('"footer" had to load the first time.');
    expect(red.problems[0]).toContain('load that before the sweep');

    const app = lazyPage();
    const { unmount } = render(app);
    await footer();
    unmount();
    const loaded = await sweep(app, bad, options);
    expect(loaded.ok).toBe(true);
    expect(loaded.rows[0]).toMatchObject({ changed: false, kept: [] });

    const said = await sweep(
      lazyPage(),
      { 'visit fails': { serve: fails('/visit'), ready: footer } },
      options,
    );
    expect(said.ok).toBe(true);
    expect(said.rows[0]).toMatchObject({ changed: false, kept: ['footer'] });
  });

  test('a part that waits, one that was there at once, and nothing changed: three notes', async () => {
    const report = await sweep(
      <>
        {page(careful)}
        {lazyPage()}
      </>,
      { 'profile never comes': never() },
      {
        ready: () => screen.findByText('Ada', { selector: 'p' }).then(footer),
        timeoutMs: 100,
      },
    );
    expect(report.rows[0]).toMatchObject({
      changed: false,
      unchanged: ['dashboard'],
      kept: ['footer'],
    });
    expect(formatBadResponses(report)).toContain(
      '✓ held, nothing changed after the response, "dashboard" still as before the response, "footer" there from the start, as if kept\n',
    );
    expect(formatBadResponses(report)).toMatch(
      /\nNothing changed: right if the response never comes, .* held the answer already\.$/,
    );
  });

  test('a response that changes nothing on an honest page holds, with a note', async () => {
    api.normal['/flags'] = async () => ({ beta: false });
    function Page() {
      const flags = useGet<{ beta: boolean }>('/flags');
      return (
        <SteadyState id="home">
          Ada {flags.data?.beta && 'with beta'}
        </SteadyState>
      );
    }
    const report = await sweep(
      <Page />,
      { 'flags fail': fails('/flags') },
      { timeoutMs: 100 },
    );
    expect(report.ok).toBe(true);
    expect(formatBadResponses(report)).toContain(
      '✓ held, nothing changed after the response\n',
    );
  });

  test('a response served in the turn of another names both', async () => {
    function Page() {
      const orders = useGet<string[]>('/orders');
      return (
        <>
          {page(careful)}
          <SteadyState id="orders">
            {orders.loading ? 'Loading' : (orders.data?.join() ?? 'No orders')}
          </SteadyState>
        </>
      );
    }
    const responses = {
      'profile is null': sends(null),
      'orders fail': fails('/orders'),
    };
    const ready = async () => {
      await ada();
      await screen.findByText('Lamp');
    };
    const left = await sweep(<Page />, responses, { ready, reset: undefined });
    expect(left.ok).toBe(false);
    expect(left.problems).toEqual([
      '"profile is null" was served while it was the turn of "orders fail", so that row may show what the wrong response did. Put the normal responses back in reset. If it does so already, a request of the page before was still on its way.',
    ]);
    api.reset();
    const back = await sweep(<Page />, responses, { ready });
    expect(back.ok, formatBadResponses(back)).toBe(true);
  });

  test('serve and reset may be async, and served hands back what it is given', async () => {
    const steps: string[] = [];
    let passed: unknown;
    const report = await sweep(
      page(careful),
      {
        'profile is null': async (served) => {
          await after(5);
          steps.push('serve');
          api.use('/me', async () => (passed = served(null)));
        },
        'name is missing': (served) => {
          steps.push('serve');
          api.use('/me', async () => served({}));
        },
      },
      {
        mount: (element) => {
          steps.push('mount');
          const { unmount } = render(element);
          return () => {
            steps.push('unmount');
            unmount();
          };
        },
        reset: async () => {
          await after(5);
          steps.push('reset');
          api.reset();
        },
      },
    );
    expect(report.ok).toBe(true);
    expect(passed).toBe(null);
    const row = ['serve', 'mount', 'unmount', 'reset'];
    expect(steps).toEqual([...row.slice(1), ...row, ...row]);
  });

  test('reset runs even if a mount throws, and the error comes out', async () => {
    let mounts = 0;
    const reset = vi.fn();
    await expect(
      sweep(
        page(careful),
        { 'profile is null': sends(null) },
        {
          reset,
          mount: (element) => {
            if (++mounts === 2) throw new Error('no container');
            return render(element);
          },
        },
      ),
    ).rejects.toThrow('no container');
    expect(reset).toHaveBeenCalledTimes(2);
  });

  test('a serve or a reset that throws is a problem, and the sweep goes on', async () => {
    const reset = vi.fn(async () => {
      api.reset();
      throw new Error('no server\nand more');
    });
    const report = await sweep(
      page(careful),
      {
        'cannot be set up': () => {
          throw new TypeError('server is undefined');
        },
        'profile is null': sends(null),
      },
      { reset },
    );
    expect(outcomes(report)).toEqual(['unreached', 'held']);
    expect(report.ok).toBe(false);
    expect(reset).toHaveBeenCalledTimes(3);
    expect(report.problems).toEqual([
      'reset failed after the normal page, so the responses after it may not be the normal ones: Error: no server',
      '"cannot be set up" could not be set up, so it was not tried: TypeError: server is undefined',
      'reset failed after "cannot be set up", so the responses after it may not be the normal ones: Error: no server',
      'reset failed after "profile is null", so the responses after it may not be the normal ones: Error: no server',
    ]);
  });

  test('an app that crashes before the response is served says so', async () => {
    let mounts = 0;
    function Page() {
      const [n] = useState(() => ++mounts);
      if (n > 1) throw new Error('second visit');
      return <SteadyState id="a">Ada</SteadyState>;
    }
    const report = await sweep(
      <Page />,
      { 'profile is null': sends(null) },
      { timeoutMs: 50 },
    );
    expect(outcomes(report)).toEqual(['unreached']);
    expect(report.problems).toEqual([
      'The app crashed before "profile is null" was served: Error: second visit',
    ]);
  });
});

describe('what an earlier bad response left', () => {
  /** What a client made outside the app keeps: an answer, or that it failed. */
  type Cache = Map<string, Answer<Profile>>;
  /** Shows what is kept, and asks again behind it, as React Query does. */
  function useKept(cache: Cache): Answer<Profile> {
    const [, setCount] = useState(0);
    useEffect(() => {
      const keep = (answer: Answer<Profile>) => {
        cache.set('/me', answer);
        setCount((n) => n + 1);
      };
      api.get('/me').then(
        (data) => keep({ data: data as Profile, loading: false }),
        // A failure does not push out what was there.
        () => keep({ error: true, loading: false, ...cache.get('/me') }),
      );
    }, [cache]);
    return cache.get('/me') ?? { loading: true };
  }
  function Me({
    cache,
    show,
  }: {
    cache: Cache;
    show: (answer: Answer<Profile>) => ReactNode;
  }) {
    return <>{show(useKept(cache))}</>;
  }
  /** Nothing at all while it loads, which is the mistake. The rest is right. */
  const late = ({ data, loading }: Answer<Profile>) => (
    <SteadyState id="dashboard">
      {loading ? null : data?.name ? <p>{data.name}</p> : <p>No profile</p>}
    </SteadyState>
  );
  const kiln = <h1>Kiln</h1>;
  const quick = { timeoutMs: 300 };
  const left = (now: string, before: string, part = '"dashboard"') =>
    `"${now}" was served to a page that did not start afresh: ${part} looked from the start as "${before}" had left it, so a cache or a store outside the app kept that. Pass the app as a function that makes a new one, or clear it in reset. If a part only had to load its code, as with React.lazy, load that before the sweep.`;

  test('one cache for the whole sweep is not OK, and the report says which response left what', async () => {
    const responses = {
      'profile is null': sends(null),
      'profile never comes': never(),
    };
    const cache: Cache = new Map();
    const shared = await sweep(
      <Me cache={cache} show={late} />,
      responses,
      quick,
    );
    expect(shared.ok).toBe(false);
    expect(shared.rows[1]).toEqual({
      response: 'profile never comes',
      outcome: 'unreached',
      regions: {},
      changed: false,
      unchanged: [],
      kept: [],
      findings: [],
    });
    expect(`\n${formatBadResponses(shared)}\n`).toBe(`
Bad responses: 1 of 2 held, 0 broken, 0 escaped, 1 unreached. NOT OK
! ${left('profile never comes', 'profile is null')}

response \\ region    dashboard
profile is null      ●          ✓ held
profile never comes  ·          ? unreached, proves nothing

● has content   ○ gone, allowed or with another part   ✗ broken   · not judged
`);

    // The two ways out that it names both find the mistake.
    const fresh = await sweep(
      () => <Me cache={new Map()} show={late} />,
      responses,
      quick,
    );
    const cleared = await sweep(<Me cache={cache} show={late} />, responses, {
      ...quick,
      reset: () => {
        api.reset();
        cache.clear();
      },
    });
    cache.clear();
    for (const report of [fresh, cleared]) {
      expect(report.problems).toEqual([]);
      expect(kinds(report)).toContainEqual([
        'profile never comes',
        'dashboard',
        'blank',
      ]);
    }
  });

  test('it is seen in every later row, and neither its ready nor a finding changes that', async () => {
    const show = (answer: Answer<Profile>) =>
      answer.data?.name === null ? (
        <SteadyState id="dashboard" />
      ) : (
        late(answer)
      );
    const report = await sweep(
      <Me cache={new Map()} show={show} />,
      {
        'profile is null': sends(null),
        'profile fails': fails(),
        'profile never comes': {
          serve: never(),
          ready: () => screen.findByText('No profile'),
        },
        'name is null': sends({ name: null }),
      },
      quick,
    );
    expect(outcomes(report)).toEqual([
      'held',
      'unreached',
      'unreached',
      'unreached',
    ]);
    expect(report.problems).toEqual([
      left('profile fails', 'profile is null'),
      left('profile never comes', 'profile is null'),
      left('name is null', 'profile is null'),
    ]);
  });

  test('a crash that nothing caught is still told', async () => {
    const report = await sweep(
      <Me
        cache={new Map()}
        show={(answer) => {
          if (answer.data && !answer.data.name) throw new Error('no name');
          return late(answer);
        }}
      />,
      { 'profile is null': sends(null), 'name is missing': sends({}) },
      quick,
    );
    expect(outcomes(report)).toEqual(['held', 'escaped']);
  });

  test('only the part that shows it is named', async () => {
    function Orders() {
      const { data } = useGet<string[]>('/orders');
      return <SteadyState id="orders">{data?.join() ?? 'Loading'}</SteadyState>;
    }
    const report = await sweep(
      <SteadyState id="shop">
        {kiln}
        <Me cache={new Map()} show={late} />
        <Orders />
      </SteadyState>,
      {
        'profile is null': sends(null),
        'orders are empty': sends([], '/orders'),
      },
      { ...quick, ready: () => ada().then(() => screen.findByText(/Lamp/)) },
    );
    expect(report.problems).toEqual([
      left('orders are empty', 'profile is null'),
    ]);
  });

  test('a part that is not there yet: what is around it shows it', async () => {
    const show = ({ data, loading }: Answer<Profile>) =>
      loading ? null : data?.name ? (
        <SteadyState id="dashboard">{data.name}</SteadyState>
      ) : (
        <p>No profile</p>
      );
    const mayFall = ['dashboard'];
    const responses = {
      'profile is null': { serve: sends(null), mayFall },
      'profile never comes': { serve: never(), mayFall },
    };
    const shared = await sweep(
      <Me cache={new Map()} show={show} />,
      responses,
      quick,
    );
    expect(shared.problems).toEqual([
      left('profile never comes', 'profile is null', 'it'),
    ]);

    const fresh = await sweep(
      () => <Me cache={new Map()} show={show} />,
      responses,
      quick,
    );
    expect(fresh.problems).toEqual([]);
    expect(kinds(fresh)).toEqual([['profile never comes', null, 'empty']]);
  });

  test('a number that is not the normal one tells it, and a clock does not hide it', async () => {
    const cart = ({ data, loading }: Answer<Profile>) => (
      <SteadyState id="cart">
        {loading ? null : `${data?.name ? 3 : 0} things`}
      </SteadyState>
    );
    let time = 0;
    const cartAndClock = ({ data, loading }: Answer<Profile>) => (
      <SteadyState id="cart">
        {loading ? null : `${data?.name ? 3 : 0} things at ${++time}`}
      </SteadyState>
    );
    const clock = (answer: Answer<Profile>) => (
      <SteadyState id="dashboard">
        {answer.loading ? null : (answer.data?.name ?? 'No profile')} {++time}
      </SteadyState>
    );
    const responses = { 'profile is null': sends(null), fails: fails() };
    const counted = await sweep(
      <Me cache={new Map()} show={cart} />,
      responses,
      { ...quick, ready: () => screen.findByText('3 things') },
    );
    expect(counted.problems).toEqual([
      left('fails', 'profile is null', '"cart"'),
    ]);
    const beside = await sweep(
      <Me cache={new Map()} show={cartAndClock} />,
      responses,
      { ...quick, ready: () => screen.findByText(/3 things/) },
    );
    expect(beside.problems).toEqual([
      left('fails', 'profile is null', '"cart"'),
    ]);
    const ticking = await sweep(
      <Me cache={new Map()} show={clock} />,
      responses,
      quick,
    );
    expect(ticking.problems).toEqual([left('fails', 'profile is null')]);
  });

  describe('no false alarm for a page that starts afresh', () => {
    const bad = {
      'profile is null': sends(null),
      'name is missing': sends({}),
      'profile fails': fails(),
      'profile never comes': never(),
      'profile is null again': sends(null),
    };
    let time = 0;
    let visits = 0;
    function Clock() {
      const [, setCount] = useState(0);
      useEffect(() => {
        const timer = setInterval(() => setCount((n) => n + 1), 5);
        return () => clearInterval(timer);
      }, []);
      return <time>{++time}</time>;
    }
    /** A store that outlives the page, but not because of a response. */
    function Visits() {
      const [before] = useState(visits);
      useEffect(() => {
        visits++;
      }, []);
      return <SteadyState id="visits">{before ? 'Back' : 'New'}</SteadyState>;
    }
    /** Two requests in one part, and one of them is only shown with a name. */
    function Both() {
      const { data } = useGet<Profile>('/me');
      const orders = useGet<string[]>('/orders');
      return (
        <SteadyState id="both">
          {name({ data, loading: false })}
          {orders.data?.join() ?? 'Loading orders'}
        </SteadyState>
      );
    }
    /** After its first load, its code is there and it starts with its data. */
    const code = () =>
      lazy(async () => ({ default: () => <Dashboard show={careful} /> }));
    function lazily() {
      const Part = code();
      return (
        <SteadyState id="dashboard">
          <Suspense fallback="Loading the code">
            <Part />
          </Suspense>
        </SteadyState>
      );
    }

    test.each<[string, () => ReactElement]>([
      ['the same words each time', () => page(careful)],
      ['a part that loads its code first', lazily],
      ['a clock beside the data', () => page(careful, <Clock />)],
      [
        'a clock in the part',
        () =>
          page((answer) => (
            <>
              <Clock /> {careful(answer)}
            </>
          )),
      ],
      ['a store that counts visits', () => page(careful, <Visits />)],
      ['two requests that race', () => <Both />],
      ['StrictMode', () => <StrictMode>{page(careful)}</StrictMode>],
    ])('%s', async (_name, app) => {
      const report = await sweep(app(), bad, quick);
      expect(outcomes(report), formatBadResponses(report)).toEqual(
        Object.keys(bad).map(() => 'held'),
      );
    });
  });

  test('code that first arrives with a bad response: a footer is no data, a spinner looks like it', async () => {
    let arrive = () => {};
    const once = (words: string) =>
      lazy(async () => {
        await new Promise<void>((resolve) => (arrive = resolve));
        return { default: () => <p>{words}</p> };
      });
    const responses = (words: string) => ({
      'profile never comes': {
        serve: never(),
        ready: () => {
          arrive();
          return screen.findByText(words);
        },
      },
      'profile fails': fails(),
    });
    const Footer = once('About Kiln');
    const footer = await sweep(
      page(
        careful,
        <SteadyState id="footer">
          <Suspense fallback="Loading">
            <Footer />
          </Suspense>
        </SteadyState>,
      ),
      responses('About Kiln'),
    );
    expect(footer.ok, formatBadResponses(footer)).toBe(true);

    const Spinner = once('Loading your profile');
    const spinner = await sweep(
      page((answer) =>
        answer.loading ? (
          <Suspense fallback="...">
            <Spinner />
          </Suspense>
        ) : (
          careful(answer)
        ),
      ),
      responses('Loading your profile'),
    );
    expect(outcomes(spinner)).toEqual(['held', 'unreached']);
    expect(spinner.problems).toEqual([
      left('profile fails', 'profile never comes'),
    ]);
  });
});

describe('the page with its normal responses', () => {
  const bad = { 'profile is null': sends(null) };

  test('ready that fails ends the sweep', async () => {
    const report = await sweep(page(careful), bad, {
      ready: () => Promise.reject(new Error('Unable to find: Bob\n<body>')),
    });
    expect(report).toMatchObject({ ok: false, rows: [], regions: [] });
    expect(report.problems).toEqual([
      'ready failed, so no bad response was tried: Error: Unable to find: Bob',
    ]);
    expect(formatBadResponses(report)).toBe(
      'Bad responses: none was tried. NOT OK\n! ready failed, so no bad response was tried: Error: Unable to find: Bob',
    );
  });

  test('a page that crashes with its normal responses', async () => {
    const report = await sweep(
      page(() => {
        throw new Error('always');
      }),
      bad,
      { ready: () => {} },
    );
    expect(report.rows).toEqual([]);
    expect(report.problems).toEqual([
      'The app crashed with its normal responses: Error: always',
    ]);
  });

  test('a part that is blank, loading, hidden or not available is not judged, and named', async () => {
    const report = await sweep(
      <>
        {page(careful)}
        <SteadyState id="badge">{null}</SteadyState>
        <SteadyState id="chart">
          <div aria-busy="true" />
        </SteadyState>
        <SteadyState id="map">
          <svg role="img" aria-label="Map" aria-busy="true" />
        </SteadyState>
        <SteadyState id="bell">
          <svg data-file="bell" />
        </SteadyState>
        <SteadyState id="menu" available={false}>
          <a href="/">Home</a>
        </SteadyState>
        <div hidden>
          <SteadyState id="drawer">text</SteadyState>
        </div>
        <SteadyState id="dialog">
          {createPortal(<p>text</p>, document.body)}
        </SteadyState>
      </>,
      bad,
      { timeoutMs: 200 },
    );
    expect(report.ok).toBe(false);
    expect(report.regions).toHaveLength(8);
    expect(report.rows[0]!.regions).toEqual({ dashboard: 'up' });
    const blank = (id: string) =>
      `"${id}" was blank with the normal responses, so no bad one can show what happens to it. If its data had not arrived, or it was not visible yet, wait for that in ready. If it is in a portal or drawn by CSS, it cannot be seen here. If it is a chart that draws nothing in jsdom, give it a size. If it is rightly empty, or an icon that the test runner replaced, mark something larger around it.`;
    expect(report.problems.sort()).toEqual(
      [
        blank('badge'),
        blank('dialog'),
        blank('bell'),
        '"map" was still loading with the normal responses, so no bad one can show what happens to it. Wait for its data in ready.',
        '"chart" was still loading with the normal responses, so no bad one can show what happens to it. Wait for its data in ready.',
        '"menu" was not available with the normal responses, so no bad one can show what happens to it.',
        '"drawer" was hidden with the normal responses, so no bad one can show what happens to it.',
      ].sort(),
    );
  });

  test('it waits for a second request that starts after ready', async () => {
    api.normal['/later'] = async () => {
      await after(60);
      return { name: 'Bob' };
    };
    function Friend() {
      const { data } = useGet<Profile>('/later');
      return <SteadyState id="friend">{data?.name}</SteadyState>;
    }
    const report = await sweep(
      <>
        {page(careful)}
        <Friend />
      </>,
      bad,
    );
    expect(report.ok, formatBadResponses(report)).toBe(true);
  });

  test('no regions, a duplicate id, an unknown requires, no responses', async () => {
    const report = await sweep(<p>Ada</p>, {});
    expect(report.problems).toEqual([
      'No <SteadyState> regions rendered, so nothing was measured.',
      'responses is empty, so there was nothing to serve.',
    ]);
    const twice = await sweep(
      <>
        <SteadyState id="a" requires={['b']}>
          Ada
        </SteadyState>
        <SteadyState id="a">a</SteadyState>
        <Dashboard show={careful} />
      </>,
      bad,
      { ready: () => screen.findByText('Ada', { selector: 'p' }) },
    );
    expect(twice.problems).toEqual([
      'The region id "a" is on screen 2 times; give each region its own id.',
      '"a" requires "b", which is not a region that rendered.',
    ]);
  });
});

describe('when a page has finished', () => {
  test('data that arrives long after it was served is waited for', async () => {
    const report = await sweep(page(blankly), {
      'profile is null': (served) =>
        api.use('/me', async () => {
          served();
          await after(200);
          return null;
        }),
    });
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
  });

  test('also when another part changes meanwhile', async () => {
    api.normal['/orders'] = async () => {
      await after(40);
      return ['Lamp'];
    };
    function Orders() {
      const { data } = useGet<string[]>('/orders');
      return <SteadyState id="orders">{data?.join() ?? 'Loading'}</SteadyState>;
    }
    const report = await sweep(
      <>
        {page(blankly)}
        <Orders />
      </>,
      {
        'profile is null': (served) =>
          api.use('/me', async () => {
            served();
            await after(250);
            return null;
          }),
      },
      { ready: () => ada().then(() => screen.findByText('Lamp')) },
    );
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
  });

  test('a page that shows something else first is judged too early, unless its ready waits', async () => {
    let found = () => {};
    /** Loads, says so, looks for a saved profile, and ends with nothing. */
    function TwoSteps() {
      const { data, loading } = useGet<Profile>('/me');
      const [looking, setLooking] = useState(true);
      found = () => setLooking(false);
      if (loading) return <p>Loading</p>;
      if (data) return <p>{data.name}</p>;
      return looking ? <p>Checking the saved profile</p> : null;
    }
    const app = (
      <>
        <h1>Kiln</h1>
        <SteadyState id="dashboard">
          <TwoSteps />
        </SteadyState>
      </>
    );
    // The known limit: nothing tells the second step from a last word.
    const early = await sweep(app, { 'profile is null': sends(null) });
    expect(outcomes(early)).toEqual(['held']);

    const report = await sweep(app, {
      'profile is null': {
        serve: sends(null),
        ready: async () => {
          await screen.findByText(/Checking/);
          found();
          await screen.findByText('Profile unavailable', undefined, {
            timeout: 100,
          });
        },
      },
    });
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
    // In its own words, though the sweep has the same limit.
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]).toMatch(
      /^The ready of "profile is null" failed: TestingLibraryElementError: Unable to find an element with the text: Profile unavailable\./,
    );
  });

  test('a ready that passes does not excuse a blank part, and one that never ends is cut off', async () => {
    const report = await sweep(
      page(blankly),
      {
        passes: { serve: sends(null), ready: () => screen.findByText('Kiln') },
        'never ends': {
          serve: sends(null),
          ready: () => new Promise(() => {}),
        },
      },
      { timeoutMs: 100 },
    );
    expect(kinds(report)).toEqual([
      ['passes', 'dashboard', 'blank'],
      ['never ends', 'dashboard', 'blank'],
    ]);
    expect(report.problems).toEqual([
      'The ready of "never ends" failed: Error: it took longer than 100 ms',
    ]);
  });

  test('polling does not hold it past timeoutMs', async () => {
    function Polls() {
      const [failed, setFailed] = useState(false);
      const [data, setData] = useState<Profile>();
      useEffect(() => {
        const ask = () =>
          api.get('/me').then(
            (data) => setData(data as Profile),
            () => setFailed(true),
          );
        void ask();
        const timer = setInterval(ask, 30);
        return () => clearInterval(timer);
      }, []);
      return (
        <SteadyState id="order">
          {failed ? 'No news' : (data?.name ?? 'Loading')}
        </SteadyState>
      );
    }
    const report = await sweep(
      <Polls />,
      { 'every poll fails': fails() },
      { quietMs: 80, timeoutMs: 200 },
    );
    expect(report.ok, formatBadResponses(report)).toBe(true);
  });

  test('a value that lands in a field is a change', async () => {
    const report = await sweep(
      page(({ data }) => <input value={data?.name ?? ''} readOnly />),
      { 'name is odd': sends({ name: '?' }) },
      { ready: () => screen.findByDisplayValue('Ada') },
    );
    expect(report.rows[0]).toMatchObject({ outcome: 'held', changed: true });
  });

  test('"Loading" for ever passes, with a note', async () => {
    const report = await sweep(
      page(({ data }) => data?.name ?? 'Loading'),
      { 'profile fails': fails() },
      { timeoutMs: 100 },
    );
    expect(report.ok).toBe(true);
    expect(report.rows[0]).toMatchObject({
      changed: false,
      unchanged: ['dashboard'],
    });
    expect(formatBadResponses(report)).toContain(
      '✓ held, nothing changed after the response',
    );
  });

  test('the note names the part when others did change', async () => {
    function Header() {
      const { error } = useGet<Profile>('/me');
      return (
        <SteadyState id="header">{error ? 'Offline' : 'Kiln'}</SteadyState>
      );
    }
    const report = await sweep(
      <>
        <Header />
        {page(({ data }) => data?.name ?? 'Loading')}
      </>,
      { 'profile fails': fails() },
      { timeoutMs: 100 },
    );
    expect(formatBadResponses(report)).toContain(
      '✓ held, "dashboard" still as before the response',
    );
  });

  let ticks = 0;
  /**
   * Shows something else every few milliseconds. It goes on where the page
   * before it stopped, as a clock does: one that began again could show just
   * what the normal page ended with, and then it would count as normal.
   */
  function Ticker({ shows }: { shows: (n: number) => string }) {
    const [n, setN] = useState(() => ++ticks);
    useEffect(() => {
      const timer = setInterval(() => setN(++ticks), 5);
      return () => clearInterval(timer);
    }, []);
    return <SteadyState id="ticker">{shows(n)}</SteadyState>;
  }

  test('a clock is quiet, and does not hide that the rest never changed', async () => {
    const report = await sweep(
      <>
        <Ticker shows={(n) => `12:00:${n}`} />
        {page(careful)}
      </>,
      { 'profile is null': sends(null), 'profile never comes': never() },
      { timeoutMs: 300 },
    );
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.rows.map((row) => row.unchanged)).toEqual([
      ['ticker'],
      ['ticker', 'dashboard'],
    ]);
    expect(report.rows[1]!.changed).toBe(false);
  });

  test('a clock does not make a kept answer pass without a word', async () => {
    const kept: Profile = { name: 'Ada' };
    function Kept() {
      useGet('/me');
      return <SteadyState id="profile">{kept!.name}</SteadyState>;
    }
    const report = await sweep(
      <>
        <Ticker shows={(n) => `12:00:${n}`} />
        <Kept />
      </>,
      { 'profile fails': fails() },
      { timeoutMs: 100 },
    );
    expect(formatBadResponses(report)).toMatch(
      /nothing changed after the response|unreached/,
    );
  });

  test('a random value costs the wait, and is named', async () => {
    const letters = () =>
      Array.from({ length: 12 }, () =>
        String.fromCharCode(97 + Math.floor(Math.random() * 26)),
      ).join('');
    function Tip() {
      const [tip] = useState(letters);
      return <SteadyState id="tip">{tip}</SteadyState>;
    }
    const report = await sweep(
      <>
        <Tip />
        {page(careful)}
      </>,
      { 'profile is null': sends(null) },
      { timeoutMs: 200 },
    );
    expect(report.ok).toBe(true);
    expect(report.rows[0]!.unchanged).toEqual(['tip']);
  });

  test('words that never stop changing are a problem that names the part and the way out', async () => {
    const report = await sweep(
      <>
        {/* Never the same words twice: a look at every third of three would see no change. */}
        <Ticker shows={(n) => 'on and '.repeat(n)} />
        {page(careful)}
      </>,
      { 'profile is null': sends(null) },
      { quietMs: 100, timeoutMs: 200 },
    );
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual([
      '"ticker" was still changing after 200 ms with the normal responses. Hold still in the test what changes by itself, or raise timeoutMs if it was loading.',
      '"ticker" was still changing after 200 ms with "profile is null". Hold still in the test what changes by itself, or raise timeoutMs if it was loading.',
    ]);
    expect(outcomes(report)).toEqual(['held']);
  });
});

test('fake timers that run by themselves', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const report = await sweep(page(blankly), {
      'profile is null': sends(null),
    });
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
  } finally {
    vi.useRealTimers();
  }
});

describe('what counts as content', () => {
  /** What a part that shows `content` is, once the profile is null. */
  async function judged(
    content: ReactNode,
    around: (part: ReactNode) => ReactNode = (part) => part,
  ) {
    const report = await sweep(
      <Dashboard
        show={({ data, loading }) => (
          <>
            <h1>{loading ? 'Loading' : 'Kiln'}</h1>
            {around(
              <SteadyState id="part">
                {loading ? 'wait' : data ? data.name : content}
              </SteadyState>,
            )}
          </>
        )}
      />,
      { 'profile is null': sends(null) },
    );
    expect(report.problems).toEqual([]);
    return report.rows[0]!.regions.part;
  }

  function Shadow({ children }: { children: string }) {
    const [host, setHost] = useState<HTMLElement | null>(null);
    useEffect(() => {
      if (host && !host.shadowRoot) {
        host.attachShadow({ mode: 'open' }).innerHTML = children;
      }
    }, [host, children]);
    return <div ref={setHost} />;
  }

  test.each<[string, ReactNode]>([
    ['text', 'text'],
    ['zero', 0],
    [
      'an icon',
      <svg>
        <path d="M0 0h9" />
      </svg>,
    ],
    ['an image', <img src="/a.png" />],
    ['words for an image', <img alt="Ada" />],
    ['a canvas', <canvas />],
    ['a video', <video />],
    ['an empty field', <input />],
    ['a button', <button />],
    ['a drawn image', <div role="img" aria-label="Ada" />],
    ['a meter', <meter value={0.4} />],
    ['a progress bar that says how far it is', <progress value={0.4} />],
    ['something in a shadow root', <Shadow>{'<p>text</p>'}</Shadow>],
    [
      'a visible child of an invisible parent',
      <div style={{ visibility: 'hidden' }}>
        old
        <p style={{ visibility: 'visible' }}>text</p>
      </div>,
    ],
    [
      'a visible image deep in an invisible parent',
      <div style={{ visibility: 'hidden' }}>
        <button>
          <span style={{ visibility: 'visible' }}>
            <img alt="Ada" />
          </span>
        </button>
      </div>,
    ],
  ])('%s does', async (_name, content) => {
    expect(await judged(content)).toBe('up');
  });

  test.each<[string, ReactNode]>([
    ['nothing', null],
    ['an empty shell', <div className="card" children={<p />} />],
    ['white space', <p>{' \n\u00a0'}</p>],
    ['zero-width characters', <span>{'\u200c'}</span>],
    ['an image without an address', <img />],
    ['a hidden field', <input type="hidden" value="a" readOnly />],
    ['a style', <style>{'.a { color: red }'}</style>],
    ['a script', <script type="application/json">{'{}'}</script>],
    ['a template', <template>text</template>],
    ['hidden', <p hidden>text</p>],
    ['display: none', <p style={{ display: 'none' }}>text</p>],
    ['an empty shadow root', <Shadow>{'<style>p{}</style>'}</Shadow>],
    ['visibility: hidden', <p style={{ visibility: 'hidden' }}>text</p>],
    ['visibility: collapse', <p style={{ visibility: 'collapse' }}>text</p>],
    [
      'what inherits that',
      <div style={{ visibility: 'hidden' }}>
        <p>text</p>
        <button>Retry</button>
        <svg>
          <path d="M0 0h9" />
        </svg>
      </div>,
    ],
    ['an invisible field', <input style={{ visibility: 'hidden' }} />],
    [
      'an invisible sign of loading',
      <div style={{ visibility: 'hidden' }}>
        <div aria-busy="true" />
        <progress />
      </div>,
    ],
    [
      'a visible child with nothing in it',
      <div style={{ visibility: 'hidden' }}>
        old
        <p style={{ visibility: 'visible' }} />
      </div>,
    ],
    [
      'something invisible in a shadow root',
      <Shadow>{'<p style="visibility: hidden">text</p>'}</Shadow>,
    ],
  ])('%s does not', async (_name, content) => {
    expect(await judged(content)).toBe('blank');
  });

  test('a part of a list, a table, a select or a drawing', async () => {
    expect(await judged(<li>a</li>, (part) => <ul>{part}</ul>)).toBe('up');
    expect(await judged(<li />, (part) => <ul>{part}</ul>)).toBe('blank');
    const table = (part: ReactNode) => (
      <table>
        <tbody>{part}</tbody>
      </table>
    );
    const row = (cell: ReactNode) => (
      <tr>
        <td>{cell}</td>
      </tr>
    );
    expect(await judged(row('a'), table)).toBe('up');
    expect(await judged(row(null), table)).toBe('blank');
    const svg = (part: ReactNode) => <svg>{part}</svg>;
    expect(await judged(<circle r="4" />, svg)).toBe('up');
    expect(await judged(<g />, svg)).toBe('blank');
  });

  test('a chart that lost what was drawn in it is blank, and an empty icon beside words is not', async () => {
    const chart = (data: unknown) => (
      <svg role="img" aria-label="Sales">
        <title>Sales</title>
        <desc>Sales by month</desc>
        <defs>
          <clipPath id="clip">
            <rect width="9" height="9" />
          </clipPath>
        </defs>
        <g className="axis" />
        <g className="line">{data ? <path d="M0 0L9 9" /> : <path d="" />}</g>
      </svg>
    );
    const report = await sweep(
      <Dashboard
        show={({ data }) => (
          <>
            <h1>{data?.name ?? 'Kiln'}</h1>
            <SteadyState id="chart">{chart(data)}</SteadyState>
            <SteadyState id="news">
              <svg data-file="bell" /> News
            </SteadyState>
            <SteadyState id="close">
              <button aria-label="Close">
                <svg data-file="cross" />
              </button>
            </SteadyState>
          </>
        )}
      />,
      { 'sales are null': sends(null) },
      { timeoutMs: 200 },
    );
    expect(report.problems).toEqual([]);
    expect(report.rows[0]!.regions).toEqual({
      chart: 'blank',
      news: 'up',
      close: 'up',
    });
  });

  test('a sheet of styles that hides it', async () => {
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '.off { display: none } .unseen { visibility: hidden }';
    try {
      expect(await judged(<p className="off">text</p>)).toBe('blank');
      expect(await judged(<p className="unseen">text</p>)).toBe('blank');
    } finally {
      style.remove();
    }
  });

  test('something around a part makes it invisible: gone, unless it shows itself', async () => {
    const report = await sweep(
      <Dashboard
        show={({ data, loading }) => (
          <>
            <h1>Kiln</h1>
            <div style={{ visibility: loading || data ? undefined : 'hidden' }}>
              <SteadyState id="words">{data?.name ?? 'text'}</SteadyState>
              <section>
                <SteadyState id="field">
                  <input />
                </SteadyState>
              </section>
              <SteadyState id="shown">
                <p style={{ visibility: 'visible' }}>text</p>
              </SteadyState>
            </div>
          </>
        )}
      />,
      { 'profile is null': sends(null) },
    );
    expect(report.problems).toEqual([]);
    expect(report.rows[0]!.regions).toEqual({
      words: 'gone',
      field: 'gone',
      shown: 'up',
    });
    expect(report.findings.map(({ message }) => message)).toEqual([
      expect.stringMatching(/^"words" is hidden by something around it\./),
      expect.stringMatching(/^"field" is hidden by something around it\./),
    ]);
  });

  test('a page that is invisible as a whole is empty', async () => {
    const report = await sweep(
      <Dashboard
        show={({ data, loading }) => (
          <main style={{ visibility: loading || data ? 'visible' : 'hidden' }}>
            <SteadyState id="dashboard">{data?.name ?? 'text'}</SteadyState>
          </main>
        )}
      />,
      { 'profile is null': { serve: sends(null), mayFall: ['dashboard'] } },
    );
    expect(kinds(report)).toEqual([['profile is null', null, 'empty']]);
  });

  test('an app mounted in something invisible is judged as any other', async () => {
    const report = await sweep(
      page(({ data, loading }) =>
        loading ? 'Loading' : data ? <p>{data.name}</p> : null,
      ),
      {
        'profile is null': sends(null),
        'profile is Bo': sends({ name: 'Bo' }),
      },
      {
        mount: (element) => {
          const container = document.body.appendChild(
            document.createElement('div'),
          );
          container.style.visibility = 'hidden';
          return render(element, { container });
        },
      },
    );
    expect(report.problems).toEqual([]);
    expect(kinds(report)).toEqual([['profile is null', 'dashboard', 'blank']]);
  });

  test('a page that only turned invisible so far is not finished', async () => {
    function Part({ outside }: { outside: boolean }) {
      const { data, loading } = useGet<Profile>('/me');
      const failed = !loading && !data;
      const [told, tell] = useState(false);
      useEffect(() => {
        if (!failed) return;
        const timer = setTimeout(tell, 120, true);
        return () => clearTimeout(timer);
      }, [failed]);
      const style = { visibility: failed && !told ? 'hidden' : 'visible' };
      const text = data?.name ?? (told ? 'Profile unavailable' : 'Loading');
      return outside ? (
        <div style={style as object}>
          <SteadyState id="around">{text}</SteadyState>
        </div>
      ) : (
        <SteadyState id="within">
          <p style={style as object}>{text}</p>
        </SteadyState>
      );
    }
    for (const outside of [false, true]) {
      const report = await sweep(<Part outside={outside} />, {
        'profile is null': sends(null),
      });
      expect(report.ok, formatBadResponses(report)).toBe(true);
    }
  });

  test('what is inside a part belongs to it, what is beside it does not', async () => {
    const report = await sweep(
      <>
        <SteadyState id="outer">
          <SteadyState id="inner">
            <Dashboard show={careful} />
          </SteadyState>
        </SteadyState>
        <SteadyState id="blank">
          <Dashboard show={name} />
        </SteadyState>
        beside
      </>,
      { 'profile is null': sends(null) },
      { ready: () => screen.findAllByText('Ada'), timeoutMs: 200 },
    );
    expect(report.rows[0]!.regions).toEqual({
      outer: 'up',
      inner: 'up',
      blank: 'blank',
    });
  });
});

describe('the page itself', () => {
  test('StrictMode finds the same, and React has nothing to say', async () => {
    const said = vi.mocked(console.error);
    const plain = page(blankly);
    const responses = {
      'profile is null': sends(null),
      'profile fails': fails(),
    };
    const report = await sweep(plain, responses);
    expect(await sweep(<StrictMode>{plain}</StrictMode>, responses)).toEqual(
      report,
    );
    expect(said.mock.calls).toEqual([]);
    const scope = globalThis as Record<string, unknown>;
    const before = scope.IS_REACT_ACT_ENVIRONMENT;
    scope.IS_REACT_ACT_ENVIRONMENT = true; // as under Jest
    try {
      expect(await sweep(plain, responses)).toEqual(report);
      expect(scope.IS_REACT_ACT_ENVIRONMENT).toBe(true);
    } finally {
      scope.IS_REACT_ACT_ENVIRONMENT = before;
    }
    expect(said.mock.calls).toEqual([]);
  });

  /** Everything the page was made of while a sweep had it mounted. */
  async function markup(
    run: (mount: BadResponsesOptions['mount'], app: ReactElement) => unknown,
  ) {
    const seen = new Set<string>();
    await run(
      (element) => {
        const { container, unmount } = render(element);
        const look = () => seen.add(container.innerHTML);
        look();
        const watcher = new MutationObserver(look);
        watcher.observe(container, { childList: true, subtree: true });
        return () => {
          look();
          watcher.disconnect();
          unmount();
        };
      },
      <main>
        <ErrorBoundary fallback={<i>Sorry</i>}>
          <SteadyState id="a">
            <Chaos id="a">
              <b>Ada</b>
            </Chaos>
          </SteadyState>
        </ErrorBoundary>
      </main>,
    );
    return [...seen];
  }

  test('only this sweep adds marks to the page', async () => {
    const up = '<main><b>Ada</b></main>';
    const plain = [up, '<main><i>Sorry</i></main>'];
    expect(
      await markup((mount, app) => runBlastRadius(app, { mount })),
    ).toEqual(plain);
    expect(
      await markup((mount, app) =>
        runRecovery(app, { mount, recover: () => {} }),
      ),
    ).toEqual(plain);
    expect(render(<SteadyState id="a">Ada</SteadyState>).container.innerHTML) //
      .toBe('Ada');
    cleanup();
    const mark = '<template></template>';
    expect(
      await markup((mount, app) =>
        runBadResponses(app, {
          mount,
          ready: ada,
          responses: { x: () => {} },
          timeoutMs: 20,
        }),
      ),
    ).toEqual([`${mark}<main>${mark}<b>Ada</b>${mark}</main>${mark}`]);
  });

  test('a <Chaos> on the page never fails here', async () => {
    const report = await sweep(
      <Chaos id="all" probability={1} enabled>
        {page(careful)}
      </Chaos>,
      { 'profile is null': sends(null) },
    );
    expect(report.ok).toBe(true);
  });

  test('an update in place keeps the marks around the part', async () => {
    function Page() {
      const { data, loading } = useGet<Profile>('/me');
      const [open, setOpen] = useState(false);
      useEffect(() => {
        if (!loading) setOpen(true);
      }, [loading]);
      return (
        <ul>
          {open && <li>first</li>}
          <SteadyState id={open ? 'open' : 'closed'}>
            {open && data ? <li>{data.name}</li> : open ? null : <li>wait</li>}
          </SteadyState>
          {open && <li>last</li>}
        </ul>
      );
    }
    const report = await sweep(<Page />, { 'profile is null': sends(null) });
    expect(report.regions.map(({ id }) => id)).toEqual(['open']);
    expect(kinds(report)).toEqual([['profile is null', 'open', 'blank']]);
  });

  test('a page mounted without act, that commits later', async () => {
    const { createRoot } = await import('react-dom/client');
    const scope = globalThis as Record<string, unknown>;
    const before = scope.IS_REACT_ACT_ENVIRONMENT;
    scope.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      const report = await sweep(
        page(blankly),
        { 'profile is null': sends(null) },
        {
          mount: async (element) => {
            const container = document.body.appendChild(
              document.createElement('div'),
            );
            const root = createRoot(container);
            root.render(element);
            return () => {
              root.unmount();
              container.remove();
            };
          },
        },
      );
      expect(kinds(report)).toEqual([
        ['profile is null', 'dashboard', 'blank'],
      ]);
    } finally {
      scope.IS_REACT_ACT_ENVIRONMENT = before;
    }
  });
});

test('the printed report', async () => {
  const report = await sweep(
    <>
      <SteadyState id="header">
        <h1>Kiln</h1>
      </SteadyState>
      <ErrorBoundary fallback={<p>Sorry</p>}>
        <SteadyState id="dashboard">
          <Dashboard
            show={({ data, loading, error }) => {
              if (error) throw new Error('no profile');
              return loading ? 'Loading' : data?.name;
            }}
          />
        </SteadyState>
      </ErrorBoundary>
    </>,
    {
      'profile is null': sends(null),
      'name is missing': sends({}),
      'profile fails': { serve: fails(), mayFall: ['dashboard'] },
      'profile never comes': never(),
      'orders fail': fails('/orders'),
    },
    { timeoutMs: 200 },
  );
  expect(`\n${formatBadResponses(report)}\n`).toBe(`
Bad responses: 2 of 5 held, 2 broken, 0 escaped, 1 unreached. NOT OK
! ${report.problems[0]}

response \\ region    header  dashboard
profile is null      ●       ✗          ✗ broken
name is missing      ●       ✗          ✗ broken
profile fails        ●       ○          ✓ held
profile never comes  ●       ●          ✓ held, nothing changed after the response, "dashboard" still as before the response
orders fail          ·       ·          ? unreached, proves nothing

● has content   ○ gone, allowed or with another part   ✗ broken   · not judged
Nothing changed: right if the response never comes, or if the page does not show it. Otherwise something may have held the answer already.

Findings:
  ✗ dashboard (blank), when: profile is null, name is missing
    "dashboard" is on the page with nothing to see in it. Say there what is wrong. If it is a skeleton that waits, give it aria-busy="true".
`);
});

test('code written for 2.2 still compiles', () => {
  // Every kind and outcome of the reports of 2.2, and no more.
  const kind = (
    violation:
      | BlastRadiusReport['violations'][number]
      | RecoveryReport['violations'][number],
  ): string => {
    switch (violation.kind) {
      case 'spread':
      case 'half-alive':
      case 'stuck':
        return violation.fault;
    }
  };
  const outcome = (row: RecoveryReport['rows'][number]): string => {
    switch (row.outcome) {
      case 'contained':
      case 'violated':
      case 'escaped':
      case 'unreached':
        return row.regions['a'] satisfies 'up' | 'down' | undefined as string;
    }
  };
  const run: typeof runBlastRadius = (app, options) =>
    runBlastRadius(app, options);
  const print: typeof formatBlastRadius = (report) => formatBlastRadius(report);
  expect([kind, outcome, run, print]).toHaveLength(4);

  // And how `served` may be called.
  const served = ((response?: unknown) => response) as Served;
  const passed: number = served(1);
  const nothing: void = served();
  expect([passed, nothing]).toEqual([1, undefined]);
});
