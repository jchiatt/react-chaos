import type { ReactNode } from 'react';

declare const App: () => ReactNode;

// #region switch
import { createRoot } from 'react-dom/client';
import { ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation();

createRoot(document.getElementById('root')!).render(
  <ChaosProvider enabled={seed !== undefined} seed={seed}>
    <App />
  </ChaosProvider>,
);
// #endregion switch
