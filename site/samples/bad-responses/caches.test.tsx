// @vitest-environment jsdom
// One page in four apps, each with a cache of its own. Every page holds, and
// that counts only if it starts afresh each time: with one client for the whole
// sweep the report would not be ok.
import {
  ApolloClient,
  gql,
  HttpLink,
  InMemoryCache,
  type TypedDocumentNode,
} from '@apollo/client';
import {
  ApolloProvider,
  useQuery as useApolloQuery,
} from '@apollo/client/react';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  createMemoryRouter,
  Outlet,
  RouterProvider,
  useLoaderData,
} from 'react-router';
import useSWR, { SWRConfig } from 'swr';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SteadyState } from 'react-chaos';
import {
  formatBadResponses,
  runBadResponses,
  type BadResponsesReport,
  type Served,
} from 'react-chaos/experiment';

interface Me {
  profile: { name: string } | null;
}

const load = async (): Promise<Me> => {
  const response = await fetch('/api/me');
  if (!response.ok) throw new Error(`Profile: ${response.status}`);
  return response.json();
};

/** What the dashboard says, whichever client loaded its data. */
function Dashboard({ me, loading }: { me?: Me; loading: boolean }) {
  return (
    <SteadyState id="dashboard">
      {loading ? (
        <p>Loading</p>
      ) : me?.profile ? (
        <h2>Welcome back, {me.profile.name}</h2>
      ) : (
        <p>We could not load your profile.</p>
      )}
    </SteadyState>
  );
}

const server = setupServer(
  http.get('/api/me', () => HttpResponse.json({ profile: { name: 'Ada' } })),
  http.post('/graphql', () =>
    HttpResponse.json({ data: { profile: { name: 'Ada' } } }),
  ),
);
beforeAll(() => server.listen());
afterAll(() => server.close());

const failed = () => new HttpResponse(null, { status: 500 });
const responses = {
  'profile is null': (served: Served) =>
    server.use(
      http.get('/api/me', () => served(HttpResponse.json({ profile: null }))),
      http.post('/graphql', () =>
        served(HttpResponse.json({ data: { profile: null } })),
      ),
    ),
  'request fails': (served: Served) =>
    server.use(
      http.get('/api/me', () => served(failed())),
      http.post('/graphql', () => served(failed())),
    ),
  'no answer': (served: Served) =>
    server.use(
      http.all('*', async () => {
        served();
        await delay('infinite');
      }),
    ),
};

const sweep = (app: () => React.ReactElement, clear?: () => unknown) =>
  runBadResponses(app, {
    mount: (element) => render(element),
    ready: () => screen.findByText('Welcome back, Ada'),
    responses,
    reset: async () => {
      server.resetHandlers();
      await clear?.();
    },
  });

/** Every row held, and only the response that never came left "Loading". */
const holds = (report: BadResponsesReport) => {
  expect(report.ok, formatBadResponses(report)).toBe(true);
  expect(report.rows.map((row) => row.unchanged)).toEqual([
    [],
    [],
    ['dashboard'],
  ]);
};

test('React Query', async () => {
  function Page() {
    const { data, isPending } = useQuery({ queryKey: ['me'], queryFn: load });
    return <Dashboard me={data} loading={isPending} />;
  }
  // #region react-query
  const app = () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return (
      <QueryClientProvider client={client}>
        <Page />
      </QueryClientProvider>
    );
  };
  // #endregion react-query
  holds(await sweep(app));

  // The guide names this for a client that the app keeps.
  const kept = new QueryClient();
  kept.setDefaultOptions({ queries: { retry: false } });
  const own = () => (
    <QueryClientProvider client={kept}>
      <Page />
    </QueryClientProvider>
  );
  holds(await sweep(own, () => kept.clear()));
});

test('React Query with one client for the whole sweep', async () => {
  // The mistake is that it shows nothing while it loads. The client still has
  // the profile that was null, so with no answer the page never gets there.
  function Page() {
    const { data, isPending } = useQuery({ queryKey: ['me'], queryFn: load });
    return isPending ? (
      <SteadyState id="dashboard">{null}</SteadyState>
    ) : (
      <Dashboard me={data} loading={false} />
    );
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const report = await sweep(() => (
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>
  ));
  expect(report.ok).toBe(false);
  expect(report.rows.map((row) => row.outcome)).toEqual([
    'held',
    'unreached',
    'unreached',
  ]);
  expect(report.problems[1]).toContain(
    '"dashboard" looked from the start as "profile is null" had left it',
  );
});

test('SWR', async () => {
  function Page() {
    const { data, isLoading } = useSWR('/api/me', load);
    return <Dashboard me={data} loading={isLoading} />;
  }
  // #region swr
  const app = () => (
    <SWRConfig value={{ provider: () => new Map() }}>
      <Page />
    </SWRConfig>
  );
  // #endregion swr
  holds(await sweep(app));
});

test('Apollo Client', async () => {
  const query: TypedDocumentNode<Me> = gql`
    query Me {
      profile {
        name
      }
    }
  `;
  function Page() {
    const { data, loading } = useApolloQuery(query);
    return <Dashboard me={data} loading={loading} />;
  }
  // #region apollo
  const app = () => {
    const client = new ApolloClient({
      link: new HttpLink({ uri: '/graphql' }),
      cache: new InMemoryCache(),
    });
    return (
      <ApolloProvider client={client}>
        <Page />
      </ApolloProvider>
    );
  };
  // #endregion apollo
  holds(await sweep(app));

  // The guide names this for a client that the app keeps.
  const kept = new ApolloClient({
    link: new HttpLink({ uri: '/graphql' }),
    cache: new InMemoryCache(),
  });
  const own = () => (
    <ApolloProvider client={kept}>
      <Page />
    </ApolloProvider>
  );
  holds(await sweep(own, () => kept.clearStore()));
});

test('React Router', async () => {
  function Page() {
    return <Dashboard me={useLoaderData<Me>()} loading={false} />;
  }
  const routes = [
    {
      element: <Outlet />,
      children: [
        {
          path: '/dashboard',
          loader: load,
          element: <Page />,
          hydrateFallbackElement: <Dashboard loading />,
          errorElement: <Dashboard loading={false} />,
        },
      ],
    },
  ];
  // #region react-router
  const app = () => {
    const router = createMemoryRouter(routes, {
      initialEntries: ['/dashboard'],
    });
    return <RouterProvider router={router} />;
  };
  // #endregion react-router
  holds(await sweep(app));
});
