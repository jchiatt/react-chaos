// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, test } from 'vitest';
import { Chaos, SteadyState } from 'react-chaos';
import { formatBlastRadius, runBlastRadius } from 'react-chaos/experiment';

// #region fixed
function Checkout() {
  return (
    <ErrorBoundary fallback={<p>Checkout is not working right now.</p>}>
      <SteadyState id="card">
        <Chaos id="card-input">
          <input aria-label="Card number" />
        </Chaos>
      </SteadyState>
      <SteadyState id="pay" requires={['card']}>
        <button>Pay</button>
      </SteadyState>
    </ErrorBoundary>
  );
}
// #endregion fixed

test('every crash is contained', async () => {
  const report = await runBlastRadius(<Checkout />, {
    mount: (element) => render(element),
  });
  expect(report.ok, formatBlastRadius(report)).toBe(true);
});
