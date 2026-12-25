import type { ReactNode } from 'react';

declare const App: () => ReactNode;
declare const Profile: () => ReactNode;

// #region after
import { ChaosProvider, withChaos } from 'react-chaos';

const ChaoticProfile = withChaos(Profile, {
  id: 'profile',
  level: 3,
  message: 'boom',
});

export const app = (
  <ChaosProvider enabled={import.meta.env.DEV}>
    <App />
  </ChaosProvider>
);
// #endregion after
export { ChaoticProfile };
