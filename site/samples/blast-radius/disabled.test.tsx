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
  const pay = <button disabled={!cardWorks}>Pay</button>;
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
      {cardWorks ? (
        <SteadyState id="pay" requires={['card']}>
          {pay}
        </SteadyState>
      ) : (
        pay
      )}
    </>
  );
}
// #endregion checkout

/** The same, with the region there all the time. */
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

test('the disabled button counts as down', async () => {
  expect(await outcomes(<Checkout />)).toEqual([['contained']]);
});

// When this fails, the guide's workaround has had its day: see issue 78.
test('without the workaround it is half-alive', async () => {
  expect(await outcomes(<AlwaysMarked />)).toEqual([
    ['violated', 'pay half-alive'],
  ]);
});
