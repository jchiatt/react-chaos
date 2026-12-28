import { createContext, type ComponentType, type ReactNode } from 'react';

/**
 * What a blast-radius sweep puts in context while it has the app mounted.
 * Only `react-chaos/experiment` creates one, and it brings the sweep-mode
 * behavior of sites and regions with it, so outside a sweep a site costs what
 * it did in 2.0: one context read.
 */
export interface Sweep {
  /**
   * A hook, for `useChaos`: registers the calling site instance and returns
   * true while the sweep is failing it, or false. A site with its own
   * `enabled: false` is not registered and never fails.
   */
  useSite(id: string, enabled: boolean | undefined): boolean;
  /**
   * `<Chaos>` and `withChaos` render this around their children: it does what
   * `useSite` does, throws `error(true)` while failing, and tells regions
   * below that they sit inside the site.
   */
  Site: ComponentType<{
    id: string;
    enabled: boolean | undefined;
    error: (failing: boolean) => Error | undefined;
    children?: ReactNode;
  }>;
  /** `<SteadyState>` renders this during a sweep. */
  Region: ComponentType<{
    id: string;
    requires?: readonly string[] | undefined;
    available?: boolean | undefined;
    children?: ReactNode;
  }>;
}

export interface ChaosSettings {
  seed?: string | undefined;
  probability?: number | undefined;
  enabled?: boolean | undefined;
  faults?: readonly string[] | undefined;
  /** Set only while a sweep has the app mounted. */
  sweep?: Sweep | undefined;
}

/** One context for settings and the sweep, so a site reads one context. */
export const ChaosContext = createContext<ChaosSettings>({});

/** The query parameter that holds a targeted fault, repeatable. */
export const CHAOS_FAULT_KEY = 'chaos-fault';

/** The error react-chaos throws, so boundaries and logs can tell chaos from real bugs. */
export class ChaosError extends Error {
  readonly seed: string;
  readonly id: string;
  readonly probability: number;
  /** True when `id` failed because it was listed in `faults`, not by a seeded roll. */
  readonly targeted: boolean;

  constructor(
    message: string,
    details: {
      seed: string;
      id: string;
      probability: number;
      targeted?: boolean | undefined;
    },
  ) {
    super(message);
    this.name = 'ChaosError';
    this.seed = details.seed;
    this.id = details.id;
    this.probability = details.probability;
    this.targeted = details.targeted ?? false;
  }
}
