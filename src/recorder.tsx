import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChaosContext, type Sweep } from './context';

/** One enclosing chaos site or steady region, outermost first. */
export interface ScopeEntry {
  kind: 'site' | 'region';
  id: string;
}

export type Scope = readonly ScopeEntry[];

export interface LiveSite {
  id: string;
  scope: Scope;
}

export interface LiveRegion {
  id: string;
  scope: Scope;
  requires: readonly string[];
}

/** The sites and regions around a component during a sweep. */
const ScopeContext = createContext<Scope>([]);

/**
 * Collects what one mount of the app does. Sites and regions register from
 * effects, so only committed UI counts; each registration lasts until its
 * cleanup, so the recorder holds what is on screen now. Every registration,
 * cleanup and fault attempt counts as a change, so the app is settled only
 * once all of them stop.
 */
export class Recorder implements Sweep {
  /** The one id made to fail, once injected. */
  fault: string | undefined;
  readonly sites = new Set<LiveSite>();
  readonly regions = new Set<LiveRegion>();
  /** Scopes of fault instances that threw on screen and were then removed by a commit. */
  readonly confirmed: Scope[] = [];
  /** An error no boundary in the app caught. */
  escaped: { error: unknown; afterFault: boolean } | undefined;
  /** Bumped on every change, so a wait can tell when the app has settled. */
  version = 0;
  /** First commit of each id, used only to print the report in tree order. */
  readonly order = new Map<string, number>();
  readonly Site = Site;
  readonly Region = Region;
  private readonly threw = new WeakSet<object>();
  private readonly listeners = new Set<() => void>();

  /** Fails `fault` from now on; the sites with its id re-render and throw. */
  inject(fault: string): void {
    this.fault = fault;
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  useSite(id: string, enabled: boolean | undefined): boolean {
    return useSite(this, id, enabled, useContext(ScopeContext));
  }

  readonly subscribe = (onChange: () => void) => {
    this.listeners.add(onChange);
    return () => {
      this.listeners.delete(onChange);
    };
  };

  site(id: string, scope: Scope, instance: object): () => void {
    const site = { id, scope };
    this.sites.add(site);
    this.saw('site', id);
    return () => {
      this.sites.delete(site);
      this.version++;
      // This instance was on screen when the fault was injected, threw it,
      // and a commit has now removed it: the fault reached the screen.
      if (this.threw.has(instance)) this.confirmed.push(scope);
    };
  }

  attempt(id: string, instance: object): void {
    this.version++;
    if (id === this.fault) this.threw.add(instance);
  }

  region(id: string, scope: Scope, requires: readonly string[]): () => void {
    const region = { id, scope, requires };
    this.regions.add(region);
    this.saw('region', id);
    return () => {
      this.regions.delete(region);
      this.version++;
    };
  }

  escape(error: unknown): void {
    this.escaped ??= { error, afterFault: this.fault !== undefined };
    this.version++;
  }

  private saw(kind: string, id: string): void {
    const key = `${kind}:${id}`;
    if (!this.order.has(key)) this.order.set(key, this.order.size);
    this.version++;
  }
}

function useRecorder(): Recorder {
  return useContext(ChaosContext).sweep as Recorder;
}

/**
 * A site instance during a sweep: registered from an effect, so only a
 * committed instance counts, and re-rendered when the sweep injects its id, so
 * the fault lands on the instance already on screen. Returns true while it
 * must fail.
 */
function useSite(
  recorder: Recorder,
  id: string,
  enabled: boolean | undefined,
  scope: Scope,
): boolean {
  const on = enabled ?? true;
  const [instance] = useState(() => ({}));
  const failing = useSyncExternalStore(
    recorder.subscribe,
    () => on && recorder.fault === id,
    () => false,
  );
  useEffect(
    () => (on ? recorder.site(id, scope, instance) : undefined),
    [recorder, id, scope, on, instance],
  );
  if (failing) recorder.attempt(id, instance);
  return failing;
}

function Site({
  id,
  enabled,
  error,
  children,
}: {
  id: string;
  enabled: boolean | undefined;
  error: (failing: boolean) => Error | undefined;
  children?: ReactNode;
}): ReactElement {
  const scope = useContext(ScopeContext);
  const thrown = error(useSite(useRecorder(), id, enabled, scope));
  if (thrown) throw thrown;
  return <Inside scope={scope} kind="site" id={id} children={children} />;
}

function Region({
  id,
  requires,
  children,
}: {
  id: string;
  requires?: readonly string[] | undefined;
  children?: ReactNode;
}): ReactElement {
  const recorder = useRecorder();
  const scope = useContext(ScopeContext);
  const requiresKey = (requires ?? []).join('\u0000');
  // Registers what is committed now: a new scope or `requires` replaces the
  // old registration, and unmounting removes it.
  useEffect(
    () =>
      recorder.region(
        id,
        scope,
        requiresKey ? requiresKey.split('\u0000') : [],
      ),
    [recorder, id, scope, requiresKey],
  );
  return <Inside scope={scope} kind="region" id={id} children={children} />;
}

/** Tells the sites and regions in `children` that they sit inside `kind` `id`. */
function Inside({
  scope,
  kind,
  id,
  children,
}: ScopeEntry & { scope: Scope; children?: ReactNode }): ReactElement {
  const inner = useMemo(() => [...scope, { kind, id }], [scope, kind, id]);
  return (
    <ScopeContext.Provider value={inner}>{children}</ScopeContext.Provider>
  );
}
