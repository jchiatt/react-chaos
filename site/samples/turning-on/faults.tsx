import type { ReactNode } from 'react';

declare const App: () => ReactNode;

// #region faults
import {
  ChaosProvider,
  readChaosFaultsFromLocation,
  readChaosSeedFromLocation,
} from 'react-chaos';

const seed = readChaosSeedFromLocation(); // ?chaos=qa-1
const faults = readChaosFaultsFromLocation(); // ?chaos-fault=card-input

export const app = (
  <ChaosProvider
    enabled={seed !== undefined || faults !== undefined}
    seed={seed}
    faults={faults}
  >
    <App />
  </ChaosProvider>
);
// #endregion faults
