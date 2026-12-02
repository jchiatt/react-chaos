import { createContext, useContext } from 'react';

/**
 * Every Kiln UI component ships twice: with one planted, realistic bug
 * (`buggy`) and with the fix (`fixed`). The gallery page switches with
 * `?ds=buggy|fixed`; the CI test checks both.
 */
export type KilnMode = 'buggy' | 'fixed';

export const KilnModeContext = createContext<KilnMode>('fixed');

export function useKilnMode(): KilnMode {
  return useContext(KilnModeContext);
}
