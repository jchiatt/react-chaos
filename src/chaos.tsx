import {
  createContext,
  createElement,
  useContext,
  useMemo,
  type ComponentType,
  type ReactNode,
} from 'react';
import { ChaosError } from './ChaosError';
import { shouldFail } from './shouldFail';

export interface WithChaosOptions {
  /** Chance of failure, 0 to 1. Wins over `level` when both are given. */
  probability?: number;
  /** Chance of failure as 1 to 10, read as `level / 10`. */
  level?: number;
  /** Message for the thrown `ChaosError`. */
  message?: string;
  /** Stable name for the decision. Defaults to the component's displayName or name. */
  id?: string;
  /** Turns chaos on or off here, overriding `<ChaosProvider enabled>`. */
  enabled?: boolean;
}

export interface ChaosOptions extends WithChaosOptions {
  id: string;
}

export interface ChaosProviderProps {
  /** Seed for every decision below. Defaults to one random seed per page load. */
  seed?: string;
  /** Default chance of failure for components that set neither probability nor level. */
  probability?: number;
  /** Turns chaos on for everything below. Off unless set. */
  enabled?: boolean;
  children?: ReactNode;
}

const DEFAULT_PROBABILITY = 0.5;

const ChaosContext = createContext<Omit<ChaosProviderProps, 'children'>>({});

/** Sets the seed, default probability and on/off switch for everything below it. */
export function ChaosProvider({
  seed,
  probability,
  enabled,
  children,
}: ChaosProviderProps) {
  const outer = useContext(ChaosContext);
  const value = useMemo(
    () => ({
      seed: seed ?? outer.seed,
      probability: probability ?? outer.probability,
      enabled: enabled ?? outer.enabled,
    }),
    [seed, probability, enabled, outer],
  );
  return (
    <ChaosContext.Provider value={value}>{children}</ChaosContext.Provider>
  );
}

let sessionSeed: string | undefined;

/**
 * Throws a `ChaosError` during render when chaos is enabled and the seeded
 * decision for `id` says fail. Every render with the same seed agrees.
 */
export function useChaos(options: ChaosOptions): void {
  const settings = useContext(ChaosContext);
  if (!(options.enabled ?? settings.enabled ?? false)) return;

  const probability =
    options.probability ??
    (options.level === undefined ? undefined : options.level / 10) ??
    settings.probability ??
    DEFAULT_PROBABILITY;
  if (!(probability >= 0 && probability <= 1)) {
    throw new RangeError(
      `react-chaos: "${options.id}" needs probability 0 to 1 or level 0 to 10, got ${probability}.`,
    );
  }
  // One random seed per page load when none is given; the error reports it for replay.
  const seed =
    settings.seed ?? (sessionSeed ??= Math.random().toString(36).slice(2, 10));
  const { id } = options;

  if (shouldFail({ seed, id, probability })) {
    throw new ChaosError(
      options.message ??
        `🐵 Chaos: "${id}" failed (seed "${seed}", probability ${probability})`,
      { seed, id, probability },
    );
  }
}

/** Renders its children, or throws a `ChaosError` when the decision for `id` says fail. */
export function Chaos({
  children,
  ...options
}: ChaosOptions & { children?: ReactNode }) {
  useChaos(options);
  return <>{children}</>;
}

/**
 * Wraps a component so it may throw a `ChaosError` when it renders.
 * With `enabled: false` it returns the component untouched.
 */
export function withChaos<P extends object>(
  Component: ComponentType<P>,
  options: WithChaosOptions = {},
): ComponentType<P> {
  if (options.enabled === false) return Component;

  const name = Component.displayName || Component.name;
  const id = options.id || name;
  const chaosOptions = { ...options, id: id || 'anonymous' };
  let hinted = false;

  function WithChaos(props: P) {
    const settings = useContext(ChaosContext);
    // Only once chaos is on, and only where `process` exists: chaos that is
    // off stays silent and touches no globals.
    if (
      !id &&
      !hinted &&
      (options.enabled ?? settings.enabled) &&
      typeof process !== 'undefined' &&
      process.env.NODE_ENV !== 'production'
    ) {
      hinted = true;
      console.warn(
        'react-chaos: withChaos() wrapped a component with no name; pass an `id` option so its chaos decision is stable.',
      );
    }
    useChaos(chaosOptions);
    return createElement(Component, props);
  }
  WithChaos.displayName = `withChaos(${name || 'Component'})`;
  return WithChaos;
}
