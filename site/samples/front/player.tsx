import type { ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { Chaos, ChaosProvider } from 'react-chaos';

export function Player({ lyrics }: { lyrics: ReactNode }) {
  return (
    // #region player
    <ChaosProvider enabled seed="f5k1">
      <ErrorBoundary fallback={<p>No lyrics right now.</p>}>
        <Chaos id="lyrics" probability={0.25}>
          {lyrics}
        </Chaos>
      </ErrorBoundary>
    </ChaosProvider>
    // #endregion player
  );
}
