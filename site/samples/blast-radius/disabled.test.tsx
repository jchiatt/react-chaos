// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, test } from 'vitest';
import { Chaos, SteadyState } from 'react-chaos';
import { runBlastRadius } from 'react-chaos/experiment';

// #region checkout
function Checkout() {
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
// #endregion checkout

/** The same, without telling the sweep that Pay is unavailable. */
function AlwaysMarked() {
  const [cardWorks, setCardWorks] = useState(true);
  return (
    <>
      <ErrorBoundary fallback={null} onError={() => setCardWorks(false)}>
        <SteadyState id="card">
          <Chaos id="card-input">
            <input aria-label="Card number" />
          </Chaos>
        </SteadyState>
      </ErrorBoundary>
      <SteadyState id="pay" requires={['card']}>
        <button disabled={!cardWorks}>Pay</button>
      </SteadyState>
    </>
  );
}

const outcomes = async (page: React.ReactElement) => {
  const { rows } = await runBlastRadius(page, {
    mount: (element) => render(element),
  });
  return rows.map(({ outcome, violations }) => [
    outcome,
    ...violations.map(({ region, kind }) => `${region} ${kind}`),
  ]);
};

test('an unavailable button counts as down', async () => {
  expect(await outcomes(<Checkout />)).toEqual([['contained']]);
});

test('without available it is half-alive', async () => {
  expect(await outcomes(<AlwaysMarked />)).toEqual([
    ['violated', 'pay half-alive'],
  ]);
});
