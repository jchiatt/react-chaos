import {
  createElement,
  useContext,
  useMemo,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChaosError } from './ChaosError';
import { ChaosContext, type ChaosSettings } from './context';
import { shouldFail } from './shouldFail';

export interface WithChaosOptions {
  /** Chance of failure, 0 to 1. Wins over `level` when both are given. */
  probability?: number | undefined;
  /** Chance of failure as 1 to 10, read as `level / 10`. */
  level?: number | undefined;
  /** Message for the thrown `ChaosError`. */
  message?: string | undefined;
  /** Stable name for the decision. Defaults to the component's displayName or name. */
  id?: string | undefined;
  /** Turns chaos on or off here, overriding `<ChaosProvider enabled>`. */
  enabled?: boolean | undefined;
}

export interface ChaosOptions extends WithChaosOptions {
  id: string;
}

export interface ChaosProviderProps {
  /** Seed for every decision below. Defaults to one random seed per page load. */
  seed?: string | undefined;
  /** Default chance of failure for components that set neither probability nor level. */
  probability?: number | undefined;
  /** Turns chaos on for everything below. Off unless set. */
  enabled?: boolean | undefined;
  /**
   * Fails exactly these ids and nothing else, whatever their probability, so
   * one fault can be replayed on its own. Needs `enabled` like any chaos.
   * `[]` fails nothing. Unset, decisions are seeded as usual.
   */
  faults?: readonly string[] | undefined;
  children?: ReactNode;
}

const DEFAULT_PROBABILITY = 0.5;

/** Sets the seed, default probability and on/off switch for everything below it. */
export function ChaosProvider({
  seed,
  probability,
  enabled,
  faults,
  children,
}: ChaosProviderProps): ReactElement {
  const outer = useContext(ChaosContext);
  // Compared by content, so `faults={['a']}` written inline does not re-render below.
  const faultsKey = faults?.join('\u0000');
  const value = useMemo<ChaosSettings>(
    () => ({
      seed: seed ?? outer.seed,
      probability: probability ?? outer.probability,
      enabled: enabled ?? outer.enabled,
      faults: faults ?? outer.faults,
      sweep: outer.sweep,
    }),
    [seed, probability, enabled, faultsKey, outer],
  );
  return (
    <ChaosContext.Provider value={value}>{children}</ChaosContext.Provider>
  );
}

let sessionSeed: string | undefined;

/**
 * The error `id` throws now, or undefined. `targeted` forces the failure (a
 * listed fault or the sweep's injected one); otherwise the seed decides.
 */
function decide(
  settings: ChaosSettings,
  options: ChaosOptions,
  targeted: boolean | undefined,
): ChaosError | undefined {
  const { id } = options;
  const probability =
    options.probability ??
    (options.level === undefined ? undefined : options.level / 10) ??
    settings.probability ??
    DEFAULT_PROBABILITY;
  // One random seed per page load when none is given; the error reports it for replay.
  const seed =
    settings.seed ?? (sessionSeed ??= Math.random().toString(36).slice(2, 10));
  // Also checks the probability, so a typo is a RangeError in every mode.
  const seeded = shouldFail({ seed, id, probability });
  if (targeted === undefined ? !seeded : !targeted) return undefined;
  return new ChaosError(
    options.message ??
      (targeted
        ? `🐵 Chaos: "${id}" failed (targeted fault)`
        : `🐵 Chaos: "${id}" failed (seed "${seed}", probability ${probability})`),
    targeted
      ? { seed, id, probability: 1, targeted: true }
      : { seed, id, probability },
  );
}

/** Outside a sweep: throws when chaos is on here and the decision says fail. */
function throwIfFailing(settings: ChaosSettings, options: ChaosOptions): void {
  if (!(options.enabled ?? settings.enabled ?? false)) return;
  const error = decide(
    settings,
    options,
    settings.faults?.includes(options.id),
  );
  if (error) throw error;
}

/**
 * Throws a `ChaosError` during render when chaos is enabled and the seeded
 * decision for `id` says fail. Every render with the same seed agrees.
 */
export function useChaos(options: ChaosOptions): void {
  const settings = useContext(ChaosContext);
  // A sweep is set for the whole life of a mounted tree, so this branch, and
  // the hook in it, are the same on every render of a given component.
  if (settings.sweep) {
    const failing = settings.sweep.useSite(options.id, options.enabled);
    const error = decide(settings, options, failing);
    if (error) throw error;
  } else throwIfFailing(settings, options);
}

/** Renders its children, or throws a `ChaosError` when the decision for `id` says fail. */
export function Chaos({
  children,
  ...options
}: ChaosOptions & { children?: ReactNode }): ReactElement {
  const settings = useContext(ChaosContext);
  if (settings.sweep) return sweepSite(settings, options, children);
  throwIfFailing(settings, options);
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
      (options.enabled ?? (settings.sweep ? true : settings.enabled)) &&
      typeof process !== 'undefined' &&
      process.env.NODE_ENV !== 'production'
    ) {
      hinted = true;
      console.warn(
        'react-chaos: withChaos() wrapped a component with no name; pass an `id` option so its chaos decision is stable.',
      );
    }
    const element = createElement(Component, props);
    if (settings.sweep) return sweepSite(settings, chaosOptions, element);
    throwIfFailing(settings, chaosOptions);
    return element;
  }
  WithChaos.displayName = `withChaos(${name || 'Component'})`;
  return WithChaos;
}

/** The sweep's own site component, around `children`. */
function sweepSite(
  settings: ChaosSettings,
  options: ChaosOptions,
  children: ReactNode,
): ReactElement {
  return createElement(
    settings.sweep!.Site,
    {
      id: options.id,
      enabled: options.enabled,
      error: (failing: boolean) => decide(settings, options, failing),
    },
    children,
  );
}
