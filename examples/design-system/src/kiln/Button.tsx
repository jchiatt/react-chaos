import type { ReactNode } from 'react';
import { useKilnMode } from './mode';

export interface ButtonProps {
  children: ReactNode;
  variant?: 'primary' | 'secondary';
  onClick?: () => void;
}

/**
 * Planted bug: a fixed 128 px width with `white-space: nowrap` and
 * `overflow: hidden`, so a longer label (a translation, an email, 200% text)
 * is cut off, and in a column narrower than 128 px the button sticks out.
 * Fix: a minimum width that may grow (but never past its column), and labels
 * that wrap.
 */
export function Button({
  children,
  variant = 'primary',
  onClick,
}: ButtonProps) {
  const mode = useKilnMode();
  return (
    <button
      type="button"
      className={`kiln-button kiln-button--${variant} is-${mode}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
