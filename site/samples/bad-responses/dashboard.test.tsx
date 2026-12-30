// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useEffect, useState } from 'react';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SteadyState } from 'react-chaos';
import { formatBadResponses, runBadResponses } from 'react-chaos/experiment';

// #region dashboard
function Dashboard() {
  const [me, setMe] = useState<{ profile: { name: string } | null }>();
  useEffect(() => {
    fetch('/api/me')
      .then((response) => response.json())
      .then(setMe);
  }, []);
  if (!me) return <p>Loading</p>;
  if (!me.profile) return null;
  return <h2>Welcome back, {me.profile.name}</h2>;
}
// #endregion dashboard

// #region page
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
// #endregion page

const server = setupServer(
  http.get('/api/me', () => HttpResponse.json({ profile: { name: 'Ada' } })),
);
beforeAll(() => server.listen());
afterAll(() => server.close());

// #region test
test('the page holds when a response is bad', async () => {
  const report = await runBadResponses(<Page />, {
    mount: (element) => render(element),
    ready: () => screen.findByText('Welcome back, Ada'),
    responses: {
      'profile is null': (served) =>
        server.use(
          http.get('/api/me', () =>
            served(HttpResponse.json({ profile: null })),
          ),
        ),
    },
    reset: () => server.resetHandlers(),
  });
  expect(report.ok, formatBadResponses(report)).toBe(true);
});
// #endregion test
