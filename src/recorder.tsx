import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChaosContext, ChaosError, type Sweep } from './context';
import type { Marks } from './screen';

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
  /** False while the app says that the region is out of use. */
  available: boolean;
  /** One per mounted region, kept while its scope, `requires` or `available` change. */
  token: object;
  /** What stands before and after its children, when the recorder asks for marks. */
  marks: Marks | undefined;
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
  /** The one id made to fail, once injected. It stays set after `lift()`. */
  fault: string | undefined;
  /** True once the fault is over: from then on its sites render as usual. */
  lifted = false;
  readonly sites = new Set<LiveSite>();
  /** Mounted regions by token, available or not, each with its latest registration. */
  readonly regions = new Map<object, LiveRegion>();
  /** Scopes of fault instances that threw on screen and were then removed by a commit. */
  readonly confirmed: Scope[] = [];
  /**
   * Errors no boundary in the app caught. `injected` when it is the fault
   * the sweep injected: a targeted ChaosError with its id.
   */
  readonly escapes: Array<{
    error: unknown;
    afterFault: boolean;
    injected: boolean;
  }> = [];
  /** Bumped on every change, so a wait can tell when the app has settled. */
  version = 0;
  /** First commit of each id, used only to print the report in tree order. */
  readonly order = new Map<string, number>();
  readonly Site = Site;
  readonly Region = Region;
  private readonly threw = new WeakSet<object>();
  private readonly listeners = new Set<() => void>();

  /**
   * With `marked`, each region puts an empty `<template>` before and after its
   * children, so that what it shows can be read. Otherwise it adds nothing to
   * the page.
   */
  constructor(readonly marked = false) {}

  /**
   * Fails `fault` from now on, so the sites on screen with its id re-render
   * and throw. Returns false, injecting nothing, when no such site is on
   * screen.
   */
  inject(fault: string): boolean {
    if (![...this.sites].some((site) => site.id === fault)) return false;
    this.fault = fault;
    this.version++;
    for (const listener of [...this.listeners]) listener();
    return true;
  }

  /**
   * Ends the fault. That changes nothing on the screen, so there is nobody to
   * tell: a site that was failing threw, and none of those is mounted. The next
   * render of the site finds out.
   */
  lift(): void {
    this.lifted = true;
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

  region(
    id: string,
    scope: Scope,
    requires: readonly string[],
    available: boolean,
    token: object,
    marks?: Marks,
  ): () => void {
    const region = { id, scope, requires, available, token, marks };
    this.regions.set(token, region);
    this.saw('region', id);
    return () => {
      // A new scope, `requires` or `available` re-registers the same token
      // right after; only unmounting leaves it out.
      if (this.regions.get(token) === region) this.regions.delete(token);
      this.version++;
    };
  }

  escape(error: unknown): void {
    this.escapes.push({
      error,
      afterFault: this.fault !== undefined,
      injected:
        error instanceof ChaosError &&
        error.targeted &&
        error.id === this.fault,
    });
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
    () => on && recorder.fault === id && !recorder.lifted,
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
  available,
  children,
}: {
  id: string;
  requires?: readonly string[] | undefined;
  available?: boolean | undefined;
  children?: ReactNode;
}): ReactElement {
  const recorder = useRecorder();
  const scope = useContext(ScopeContext);
  const [token] = useState(() => ({}));
  const requiresKey = (requires ?? []).join('\u0000');
  const usable = available ?? true;
  const start = useRef<HTMLTemplateElement>(null);
  const end = useRef<HTMLTemplateElement>(null);
  // Registers what is committed now: a new scope, `requires` or `available`
  // replaces the old registration, and unmounting removes it. A marked region
  // does so before any effect runs, since an effect may ask for a response
  // that is served at once, and the page is read at that very moment.
  const useCommit = recorder.marked ? useLayoutEffect : useEffect;
  useCommit(
    () =>
      recorder.region(
        id,
        scope,
        requiresKey ? requiresKey.split('\u0000') : [],
        usable,
        token,
        start.current && end.current
          ? { start: start.current, end: end.current }
          : undefined,
      ),
    [recorder, id, scope, requiresKey, usable, token],
  );
  const inside = (
    <Inside scope={scope} kind="region" id={id} children={children} />
  );
  return recorder.marked ? (
    <>
      <template ref={start} />
      {inside}
      <template ref={end} />
    </>
  ) : (
    inside
  );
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
