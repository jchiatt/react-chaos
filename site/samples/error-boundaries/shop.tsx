import type { ReactNode } from 'react';

declare const Header: () => ReactNode;
declare const Recommendations: () => ReactNode;
declare const CardInput: () => ReactNode;
declare const PayButton: () => ReactNode;

// #region shop
import { ErrorBoundary } from 'react-error-boundary';
import { Chaos, ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation();

export const shop = (
  <ChaosProvider enabled={seed !== undefined} seed={seed}>
    <Header />
    <ErrorBoundary fallback={<p>Recommendations are unavailable.</p>}>
      <Chaos id="recommendations">
        <Recommendations />
      </Chaos>
    </ErrorBoundary>
    <ErrorBoundary fallback={<p>Checkout is not working right now.</p>}>
      <Chaos id="card-input">
        <CardInput />
      </Chaos>
      <PayButton />
    </ErrorBoundary>
  </ChaosProvider>
);
// #endregion shop
