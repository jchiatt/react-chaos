import type { ReactNode } from 'react';
import { ChaosSwitch } from './chaos';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ChaosSwitch>{children}</ChaosSwitch>
      </body>
    </html>
  );
}
