import {
  createElement,
  useContext,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChaosContext } from './context';

export interface SteadyStateProps {
  /** A stable name for a part of the page that matters to users, such as `checkout`. */
  id: string;
  /**
   * Regions this one cannot work without. When one of them is down, this one
   * must be down too: a Pay button that stays up after the card input failed
   * is a half-working form, and the blast radius reports it.
   */
  requires?: readonly string[] | undefined;
  /**
   * Whether the part can be used right now. Defaults to true. A region that is
   * not available counts as down during a sweep even though its children stay
   * mounted, so a control disabled after a crash is not reported as half-alive.
   */
  available?: boolean | undefined;
  children?: ReactNode;
}

/**
 * Marks a region whose survival a blast-radius sweep measures. It renders its
 * children and nothing else; outside a sweep it does nothing at all. The
 * region is up while it is mounted and committed, so a boundary that swaps it
 * for a fallback takes it down.
 */
export function SteadyState({
  id,
  requires,
  available = true,
  children,
}: SteadyStateProps): ReactElement {
  const { sweep } = useContext(ChaosContext);
  return sweep ? (
    createElement(sweep.Region, { id, requires, available }, children)
  ) : (
    <>{children}</>
  );
}
