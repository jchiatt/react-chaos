'use client';

import type { ReactNode } from 'react';
import { ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation(); // undefined on the server

export function ChaosSwitch({ children }: { children: ReactNode }) {
  return (
    <ChaosProvider enabled={seed !== undefined} seed={seed}>
      {children}
    </ChaosProvider>
  );
}
