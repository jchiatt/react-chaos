// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useEffect, useState } from 'react';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SteadyState } from 'react-chaos';
import {
  formatBadResponses,
  runBadResponses,
  type Served,
  type ServeResponse,
} from 'react-chaos/experiment';

// #region fixed
interface Me {
  profile?: { name?: string } | null;
}

function Dashboard() {
  const [me, setMe] = useState<Me>();
  useEffect(() => {
    fetch('/api/me')
      .then((response) => (response.ok ? response.json() : {}))
      .then(setMe, () => setMe({}));
  }, []);
  if (!me) return <p>Loading</p>;
  // #region mend
  if (!me.profile?.name) return <p>We could not load your profile.</p>;
  // #endregion mend
  return <h2>Welcome back, {me.profile.name}</h2>;
}
// #endregion fixed

function Page() {
  return (
    <>
      <h1>Kiln</h1>
      <SteadyState id="dashboard">
        <Dashboard />
      </SteadyState>
    </>
  );
}

const server = setupServer(
  http.get('/api/me', () => HttpResponse.json({ profile: { name: 'Ada' } })),
);
beforeAll(() => server.listen());
afterAll(() => server.close());

// #region responses
/** Answers /api/me with something else. */
const me =
  (answer: () => Response): ServeResponse =>
  (served) =>
    server.use(http.get('/api/me', () => served(answer())));

const responses = {
  'profile is null': me(() => HttpResponse.json({ profile: null })),
  'profile is missing': me(() => HttpResponse.json({})),
  'name is missing': me(() => HttpResponse.json({ profile: {} })),
  'request fails': me(() => new HttpResponse(null, { status: 500 })),
  'no answer': (served: Served) =>
    server.use(
      http.get('/api/me', async () => {
        served();
        await delay('infinite');
      }),
    ),
};
// #endregion responses

test('the page holds when a response is bad', async () => {
  const report = await runBadResponses(<Page />, {
    mount: (element) => render(element),
    ready: () => screen.findByText('Welcome back, Ada'),
    responses,
    reset: () => server.resetHandlers(),
  });
  expect(report.ok, formatBadResponses(report)).toBe(true);
});
