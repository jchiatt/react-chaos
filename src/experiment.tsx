import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactElement,
  type ReactNode,
} from 'react';

/** One enclosing chaos site or steady region, outermost first. */
export interface ScopeEntry {
  kind: 'site' | 'region';
  id: string;
}

export type Scope = readonly ScopeEntry[];

/** What a site or region recorded about itself during one experiment run. */
export interface RecordedNode {
  id: string;
  /** Enclosing sites and regions, outermost first. */
  scope: Scope;
  /** Order of first commit, used only to print the report in tree order. */
  order: number;
}

export interface RecordedRegion extends RecordedNode {
  requires: readonly string[];
  /** Mounted instances right now. StrictMode mounts, unmounts and mounts again. */
  mounted: number;
}

/**
 * Collects what one render of the app did while an experiment runs. Sites and
 * regions report from effects, so only committed UI counts as alive; the one
 * exception is `fire`, which records that a fault really threw, from the render
 * that throws it (that render never commits). It only adds to a set, so
 * StrictMode's double render and React's retry record the same thing.
 */
export class Recorder {
  readonly faults: readonly string[];
  readonly sites = new Map<string, RecordedNode>();
  readonly regions = new Map<string, RecordedRegion>();
  readonly fired = new Set<string>();
  /** An error no boundary in the app caught. */
  escaped: { error: unknown } | undefined;
  /** Bumped on every change, so a wait can tell when the app has settled. */
  version = 0;
  private order = 0;

  constructor(faults: readonly string[]) {
    this.faults = faults;
  }

  site(id: string, scope: Scope): void {
    if (!this.sites.has(id)) {
      this.sites.set(id, { id, scope, order: this.order++ });
      this.version++;
    }
  }

  region(id: string, scope: Scope, requires: readonly string[]): () => void {
    let region = this.regions.get(id);
    if (!region) {
      region = { id, scope, requires, order: this.order++, mounted: 0 };
      this.regions.set(id, region);
    }
    const counted = region;
    counted.mounted++;
    this.version++;
    return () => {
      counted.mounted--;
      this.version++;
    };
  }

  fire(id: string): void {
    if (!this.fired.has(id)) {
      this.fired.add(id);
      this.version++;
    }
  }

  escape(error: unknown): void {
    this.escaped ??= { error };
    this.version++;
  }
}

/** Set only while runBlastRadius renders the app. */
export const ExperimentContext = createContext<Recorder | null>(null);

const ScopeContext = createContext<Scope>([]);

/** The sites and regions around the caller. */
export function useScope(): Scope {
  return useContext(ScopeContext);
}

/**
 * Wraps children so the sites and regions below know they are inside `entry`.
 * Without an experiment it renders the children alone, as before.
 */
export function ScopeBoundary({
  scope,
  children,
}: {
  scope: Scope | null;
  children?: ReactNode;
}): ReactElement {
  return scope ? (
    <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>
  ) : (
    <>{children}</>
  );
}

/** The scope to give children of `entry`, or null when no experiment runs. */
export function useChildScope(
  recorder: Recorder | null,
  kind: ScopeEntry['kind'],
  id: string,
): Scope | null {
  const parent = useScope();
  return useMemo(
    () => (recorder ? [...parent, { kind, id }] : null),
    [recorder, parent, kind, id],
  );
}

export interface SteadyStateProps {
  /** A stable name for a part of the page that matters to users, such as `checkout`. */
  id: string;
  /**
   * Regions this one cannot work without. When one of them is down, this one
   * must be down too: a Pay button that stays up after the card input failed
   * is a half-working form, and the blast radius reports it.
   */
  requires?: readonly string[] | undefined;
  children?: ReactNode;
}

/**
 * Marks a region whose survival an experiment measures. It renders its
 * children and nothing else; outside `runBlastRadius` it does nothing at all.
 * The region is alive while it is mounted and committed, so a boundary that
 * swaps it for a fallback takes it down.
 */
export function SteadyState({
  id,
  requires,
  children,
}: SteadyStateProps): ReactElement {
  const recorder = useContext(ExperimentContext);
  const parent = useScope();
  const scope = useChildScope(recorder, 'region', id);
  const requiresKey = (requires ?? []).join('\u0000');
  useEffect(() => {
    if (!recorder) return undefined;
    return recorder.region(
      id,
      parent,
      requiresKey ? requiresKey.split('\u0000') : [],
    );
  }, [recorder, id, parent, requiresKey]);
  return <ScopeBoundary scope={scope}>{children}</ScopeBoundary>;
}
