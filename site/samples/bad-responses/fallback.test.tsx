// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useEffect, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SteadyState } from 'react-chaos';
import { formatBadResponses, runBadResponses } from 'react-chaos/experiment';

function Orders() {
  const [orders, setOrders] = useState<string[] | Error>();
  useEffect(() => {
    fetch('/api/orders')
      .then((response) => {
        if (!response.ok) throw new Error(`Orders: ${response.status}`);
        return response.json();
      })
      .then(setOrders, setOrders);
  }, []);
  if (orders instanceof Error) throw orders;
  if (!orders) return <p>Loading</p>;
  return <p>Last order: {orders[0]}</p>;
}

// #region page
function Page() {
  return (
    <>
      <h1>Kiln</h1>
      <ErrorBoundary fallback={<p>Your orders are not available.</p>}>
        <SteadyState id="orders">
          <Orders />
        </SteadyState>
      </ErrorBoundary>
    </>
  );
}
// #endregion page

const server = setupServer(
  http.get('/api/orders', () => HttpResponse.json(['Lamp'])),
);
beforeAll(() => server.listen());
afterAll(() => server.close());

test('the page holds when a response is bad', async () => {
  const report = await runBadResponses(<Page />, {
    mount: (element) => render(element),
    ready: () => screen.findByText('Last order: Lamp'),
    // #region responses
    responses: {
      'orders fail': {
        serve: (served) =>
          server.use(
            http.get('/api/orders', () =>
              served(new HttpResponse(null, { status: 500 })),
            ),
          ),
        mayFall: ['orders'],
        ready: () => screen.findByText('Your orders are not available.'),
      },
    },
    // #endregion responses
    reset: () => server.resetHandlers(),
  });
  expect(report.ok, formatBadResponses(report)).toBe(true);
});
