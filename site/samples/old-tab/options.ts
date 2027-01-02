import { test, type Page } from '@playwright/test';
import type { OldTabOptions } from 'react-chaos/old-tab';

// #region signed-in
test.use({ storageState: 'signed-in.json' });
// #endregion signed-in

export const options: Partial<OldTabOptions<Page>> = {
  // #region recover
  recover: (page) => page.getByRole('button', { name: 'Reload' }).click(),
  // #endregion recover
};
