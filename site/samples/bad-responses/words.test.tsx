// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useEffect, useState } from 'react';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { SteadyState } from 'react-chaos';
import {
  formatBadResponses,
  formatWords,
  runBadResponses,
  type ServeResponse,
} from 'react-chaos/experiment';

// #region orders
function Orders() {
  const [orders, setOrders] = useState<string[]>();
  useEffect(() => {
    fetch('/api/orders')
      .then((response) => (response.ok ? response.json() : []))
      .then(setOrders);
  }, []);
  if (!orders) return <p>Loading</p>;
  if (!orders.length) return <p>You have no orders yet.</p>;
  return <p>Last order: {orders[0]}</p>;
}
// #endregion orders

function Greeting() {
  const [me, setMe] = useState<{ name?: string }>();
  useEffect(() => {
    fetch('/api/me')
      .then((response) => response.json())
      .then(setMe);
  }, []);
  return <h1>{me ? `Hello, ${me.name}` : 'Hello'}</h1>;
}

function Picks() {
  const [picks, setPicks] = useState<string[]>([]);
  useEffect(() => {
    fetch('/api/picks')
      .then((response) => (response.ok ? response.json() : []))
      .then(setPicks);
  }, []);
  return picks.length > 0 && <p>Picked for you: {picks.join(', ')}</p>;
}

function Page() {
  return (
    <>
      <SteadyState id="greeting">
        <Greeting />
      </SteadyState>
      <SteadyState id="orders">
        <h2>Your orders</h2>
        <Orders />
      </SteadyState>
      <Picks />
    </>
  );
}

const server = setupServer(
  http.get('/api/me', () => HttpResponse.json({ name: 'Ada' })),
  http.get('/api/orders', () => HttpResponse.json(['Lamp'])),
  http.get('/api/picks', () => HttpResponse.json(['Rug'])),
);
beforeAll(() => server.listen());
afterAll(() => server.close());

/** Answers a request with something else. */
const answer =
  (path: string, response: () => Response): ServeResponse =>
  (served) =>
    server.use(http.get(path, () => served(response())));
const fails = () => new HttpResponse(null, { status: 500 });

test('the page holds when a response is bad', async () => {
  const report = await runBadResponses(<Page />, {
    mount: (element) => render(element),
    ready: async () => {
      await screen.findByText('Hello, Ada');
      await screen.findByText('Last order: Lamp');
      await screen.findByText('Picked for you: Rug');
    },
    responses: {
      'orders fail': answer('/api/orders', fails),
      'name is missing': answer('/api/me', () => HttpResponse.json({})),
      'picks fail': answer('/api/picks', fails),
    },
    reset: () => server.resetHandlers(),
  });
  // #region line
  expect(report.ok, formatBadResponses(report)).toBe(true);
  // #region words
  expect(formatWords(report)).toMatchInlineSnapshot(`
    "
    orders fail
      orders: "Your orders / You have no orders yet."

    name is missing
      greeting: "Hello, undefined"

    picks fail
      the rest of the page: nothing new, but this is gone: "Picked for you: Rug"
    "
  `);
  // #endregion words
  // #endregion line
});
