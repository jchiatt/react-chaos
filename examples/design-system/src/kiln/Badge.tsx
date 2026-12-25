import type { ReactNode } from 'react';
import { useKilnMode } from './mode';

export interface BadgeProps {
  children: ReactNode;
}

/**
 * Planted bug: the "muted clay" text token on its tint has a contrast ratio
 * near 2:1, below WCAG AA's 4.5:1 (axe `color-contrast`). Fix: the darker
 * clay token.
 */
export function Badge({ children }: BadgeProps) {
  const mode = useKilnMode();
  return <span className={`kiln-badge is-${mode}`}>{children}</span>;
}
