// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, test } from 'vitest';
import { Chaos, SteadyState } from 'react-chaos';
import { formatBlastRadius, runRecovery } from 'react-chaos/experiment';

function Checkout() {
  const [cardWorks, setCardWorks] = useState(true);
  return (
    <>
      {/* #region fixed */}
      <ErrorBoundary
        onError={() => setCardWorks(false)}
        onReset={() => setCardWorks(true)}
        fallbackRender={({ resetErrorBoundary }) => (
          <button onClick={resetErrorBoundary}>Try again</button>
        )}
      >
        {/* #endregion fixed */}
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

test('every crash is contained, and can be put right', async () => {
  const report = await runRecovery(<Checkout />, {
    mount: (element) => render(element),
    recover: () =>
      fireEvent.click(screen.getByRole('button', { name: 'Try again' })),
  });
  expect(report.ok, formatBlastRadius(report)).toBe(true);
});
