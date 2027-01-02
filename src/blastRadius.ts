import * as React from 'react';
import {
  Component,
  createElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { CHAOS_FAULT_KEY, ChaosContext } from './context';
import { Recorder, type LiveRegion, type Scope } from './recorder';

/** Undoes a mount: a function, or an object with `unmount()` such as React Testing Library's `render` result. */
export type BlastRadiusUnmount = (() => void) | { unmount(): void };

export interface BlastRadiusOptions {
  /**
   * Mounts an element somewhere and returns how to unmount it. For example
   * `(element) => render(element)` with React Testing Library, or a fresh
   * `createRoot(container)` in a browser.
   */
  mount: (
    element: ReactElement,
  ) => BlastRadiusUnmount | Promise<BlastRadiusUnmount>;
  /**
   * Fault ids to inject besides the sites the sweep discovers. A fault that
   * never reaches the screen is reported as unreached, so listing the sites
   * you expect also guards against one that quietly stopped rendering.
   */
  faults?: readonly string[] | undefined;
  /**
   * Waits for the app to settle, once after each mount and once after the
   * fault is injected. By default the sweep waits until no site or region has
   * changed for `quietMs`.
   */
  settle?: (() => Promise<void>) | undefined;
  /** How long nothing may change before the app counts as settled. Default 50. */
  quietMs?: number | undefined;
  /** The longest one default wait lasts. Default 2000. */
  timeoutMs?: number | undefined;
  /** Called after each fault, for progress. */
  onRow?: ((row: BlastRadiusRow) => void) | undefined;
}

export interface BlastRadiusRegion {
  id: string;
  /** Regions this one cannot work without (`<SteadyState requires>`). */
  requires: string[];
}

/**
 * A broken hypothesis.
 * - `spread`: the region went down although nothing allowed it to: it is not
 *   the fault, does not hold it, does not sit inside it, and no region it sits
 *   inside or requires went down as allowed. A boundary is missing or too high.
 * - `half-alive`: the region stayed up although a region it requires went
 *   down. A boundary is too low, so a half-working UI stayed on screen.
 */
export interface BlastRadiusViolation {
  fault: string;
  region: string;
  kind: 'spread' | 'half-alive';
  message: string;
}

export interface BlastRadiusRow {
  /** The one id that was made to fail. */
  fault: string;
  /**
   * - `contained`: the fault reached the screen and every hypothesis held.
   * - `violated`: the fault reached the screen and a hypothesis broke.
   * - `escaped`: no boundary in the app caught the injected error, so the
   *   whole app went down. Always a failure, whatever the regions did.
   * - `unreached`: the fault had no site on screen to inject into, nothing
   *   committed shows it reached the screen, or an unrelated error escaped
   *   while it was failing. The row proves nothing and never passes.
   */
  outcome: 'contained' | 'violated' | 'escaped' | 'unreached';
  /** Region id to `up` or `down` once the app settled with this fault. */
  regions: Record<string, 'up' | 'down'>;
  violations: BlastRadiusViolation[];
  /** A query string that replays this fault, read by `readChaosFaultsFromLocation()`. */
  replay: string;
}

export interface BlastRadiusReport {
  /** True only when the experiment had no problems and every fault was contained. */
  ok: boolean;
  /** Chaos sites on screen once the app settled with no fault, in tree order. */
  sites: string[];
  /** Steady regions on screen then, in tree order. */
  regions: BlastRadiusRegion[];
  /** Problems with the experiment itself, such as a baseline that crashed or found no sites. */
  problems: string[];
  /** One row per fault: the discovered sites, then any extra `faults`. */
  rows: BlastRadiusRow[];
  violations: BlastRadiusViolation[];
  summary: {
    faults: number;
    contained: number;
    violated: number;
    escaped: number;
    unreached: number;
  };
}

export interface RecoveryOptions extends Omit<BlastRadiusOptions, 'onRow'> {
  /**
   * Does what a person would do after the crash of `fault`, such as pressing
   * "Try again". The sweep calls it once the crash is judged and the fault is
   * over, awaits it, and waits for the app to settle once more. What it returns
   * is not used.
   */
  recover: (fault: string) => unknown;
  /**
   * Faults whose way back is not checked, for a part that is meant to stay
   * away until the next visit. `recover` is not called for them.
   */
  except?: readonly string[] | undefined;
  /** Called after each fault, for progress. */
  onRow?: ((row: RecoveryRow) => void) | undefined;
}

/**
 * A broken hypothesis: one of a blast radius, or
 * - `stuck`: the region was up before the crash, and is not up again after
 *   `recover`. It did not come back, or it was lost while recovering.
 */
export interface RecoveryViolation extends Omit<BlastRadiusViolation, 'kind'> {
  kind: BlastRadiusViolation['kind'] | 'stuck';
}

export interface RecoveryRow extends Omit<BlastRadiusRow, 'violations'> {
  /**
   * Region id to `up` or `down` once the app settled after `recover`, or null
   * when the way back was not checked, because the fault is in `except`, was
   * unreached or escaped. A region that nobody can tell from a stand-in with
   * its id is a problem, and `down`, and so is one that was not up before the
   * crash.
   */
  recovery: Record<string, 'up' | 'down'> | null;
  violations: RecoveryViolation[];
  /**
   * A query string that replays this fault, read by
   * `readChaosFaultsFromLocation()`. The fault never ends there, so it shows
   * the crash and not the way back.
   */
  replay: string;
}

export interface RecoveryReport extends Omit<
  BlastRadiusReport,
  'rows' | 'violations'
> {
  /** One row per fault: the discovered sites, then any extra `faults`. */
  rows: RecoveryRow[];
  violations: RecoveryViolation[];
}

/** Renders nothing once an error escapes every boundary in the app, and records it. */
export class ExperimentRoot extends Component<
  { recorder: Recorder; children?: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.recorder.escape(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Measures the blast radius of every chaos site in `app`. It mounts the app
 * once with no fault to discover the sites and the steady regions. Then, for
 * each fault, it mounts the app again, waits for it to settle, makes only that
 * fault's site fail, waits again, and records which regions survived.
 *
 * Pass the app with or without your own `ChaosProvider`: the sweep turns every
 * site on and decides which one fails. The exact rules are at
 * https://reactchaos.dev/docs/blast-radius#how-a-sweep-decides.
 */
export async function runBlastRadius(
  app: ReactElement,
  options: BlastRadiusOptions,
): Promise<BlastRadiusReport> {
  // With no way back to check, nothing is `stuck`.
  return sweep(app, options) as Promise<BlastRadiusReport>;
}

/**
 * Measures the blast radius of every chaos site in `app`, as `runBlastRadius`
 * does, and checks that the page can come back. Once a crash is judged, it ends
 * the fault, calls `recover` to do what a person would do, waits for the app to
 * settle, and expects every region that was up before the crash to be up again.
 * One that is not is `stuck`.
 */
export async function runRecovery(
  app: ReactElement,
  options: RecoveryOptions,
): Promise<RecoveryReport> {
  return sweep(app, options, options) as Promise<RecoveryReport>;
}

/** A row of either report: `recovery` is there when the way back is checked. */
export type SweepRow = Omit<RecoveryRow, 'recovery'> &
  Partial<Pick<RecoveryRow, 'recovery'>>;

/** One sweep, which also checks the way back when it is told how. */
async function sweep(
  app: ReactElement,
  options: BlastRadiusOptions | RecoveryOptions,
  wayBack?: RecoveryOptions,
): Promise<Omit<RecoveryReport, 'rows'> & { rows: SweepRow[] }> {
  const quietMs = options.quietMs ?? 50;
  const timeoutMs = options.timeoutMs ?? 2000;
  const problemSet = new Set<string>();
  const problems = {
    push: (problem: string) => void problemSet.add(problem),
  };
  const settle = async (recorder: Recorder, when: string) => {
    if (options.settle) await options.settle();
    else if (!(await waitForQuiet(recorder, quietMs, timeoutMs))) {
      problems.push(
        `The app was still changing after ${timeoutMs} ms ${when}; raise timeoutMs.`,
      );
    }
  };
  const mount = async <T>(run: (recorder: Recorder) => Promise<T>) => {
    const recorder = new Recorder();
    const unmount = await options.mount(
      createElement(
        ChaosContext.Provider,
        { value: { sweep: recorder } },
        createElement(ExperimentRoot, { recorder }, app),
      ),
    );
    try {
      return await run(recorder);
    } finally {
      if (typeof unmount === 'function') unmount();
      else unmount.unmount();
    }
  };

  // Discovery: what is on screen once the app settles with no fault.
  const baseline = await mount(async (recorder) => {
    await settle(recorder, 'with no faults');
    return {
      recorder,
      sites: [...recorder.sites],
      regions: [...recorder.regions.values()],
    };
  });
  const [crash] = baseline.recorder.escapes;
  if (crash) {
    problems.push(
      `The app crashed with no faults injected: ${describeError(crash.error)}`,
    );
  }
  checkUnique(baseline.regions, problems);
  const unavailable = new Set(
    baseline.regions
      .filter((region) => !region.available)
      .map((region) => region.id),
  );
  for (const id of unavailable) {
    problems.push(notAvailable(id));
  }
  const sites = idsInTreeOrder(baseline.sites, 'site', baseline.recorder);
  const regionIds = idsInTreeOrder(
    baseline.regions,
    'region',
    baseline.recorder,
  );
  const regions: BlastRadiusRegion[] = regionIds.map((id) => ({
    id,
    requires: [
      ...new Set(
        baseline.regions
          .filter((region) => region.id === id)
          .flatMap((region) => region.requires),
      ),
    ],
  }));
  if (sites.length === 0) {
    problems.push('No chaos sites rendered, so there was nothing to inject.');
  }
  if (regions.length === 0) {
    problems.push(
      'No <SteadyState> regions rendered, so nothing was measured.',
    );
  }
  const known = new Set(regionIds);
  for (const region of regions) {
    for (const required of region.requires) {
      if (!known.has(required)) {
        problems.push(
          `"${region.id}" requires "${required}", which is not a region that rendered.`,
        );
      }
    }
  }

  const faults = [...new Set([...sites, ...(options.faults ?? [])])];
  const except = new Set(wayBack?.except);
  for (const id of except) {
    if (!faults.includes(id)) {
      problems.push(`except has "${id}", which is not a fault of this sweep.`);
    }
  }
  const rows: SweepRow[] = [];
  for (const fault of faults) {
    const row = await mount(async (recorder) => {
      await settle(recorder, `before "${fault}" was injected`);
      const [crash] = recorder.escapes;
      if (crash) {
        problems.push(
          `The app crashed before "${fault}" was injected: ${describeError(crash.error)}`,
        );
      }
      const onScreen = [...recorder.regions.values()];
      checkUnique(onScreen, problems);
      // The steady state this fault lands on: each region that is up, with
      // its scope and requires as they were. Only these are judged.
      const before = regionsUp(recorder);
      const missing = regionIds.filter(
        (id) => !before.some((region) => region.id === id),
      );
      // One that was unavailable in the baseline already has its problem.
      const changed = missing.filter((id) => !unavailable.has(id));
      if (changed.length && !crash) {
        problems.push(notUp(fault, changed));
      }
      // A region the baseline did not have is in no row, so name it here.
      for (const { id, available } of onScreen) {
        if (!available && !regionIds.includes(id)) {
          problems.push(
            `Before "${fault}" was injected, "${id}" was not available; a region has to be available before a crash to be judged.`,
          );
        }
      }
      // A fault with no site on screen is not injected, so a site that
      // mounts later renders as usual and the row stays unreached.
      const injected = inject(recorder, fault);
      if (injected) await settle(recorder, `with "${fault}" failing`);
      const gone = before.filter(
        (region) => !recorder.regions.get(region.token)?.available,
      );
      const after = recorder.escapes.filter((e) => e.afterFault);
      const stray = after.find((e) => !e.injected);
      if (stray) {
        problems.push(
          `While "${fault}" was failing, an error that is not the injected fault escaped every boundary, so the row was not judged: ${describeError(stray.error)}`,
        );
      }
      const escaped = after.some((e) => e.injected);
      const reached =
        injected && !stray && (escaped || recorder.confirmed.length > 0);
      const down = new Set([...missing, ...gone.map((region) => region.id)]);
      const violations: RecoveryViolation[] = reached
        ? judge(fault, before, gone, recorder.confirmed).sort(
            (x, y) => regionIds.indexOf(x.region) - regionIds.indexOf(y.region),
          )
        : [];
      const end =
        wayBack && reached && !escaped && !except.has(fault)
          ? await comeBack(recorder, fault, before, wayBack, {
              problems,
              settle,
            })
          : undefined;
      if (end) {
        violations.push(
          ...end.stuck.sort(
            (x, y) => regionIds.indexOf(x.region) - regionIds.indexOf(y.region),
          ),
        );
      }
      const result: SweepRow = {
        fault,
        outcome: !reached
          ? 'unreached'
          : escaped
            ? 'escaped'
            : violations.length || end?.crashed
              ? 'violated'
              : 'contained',
        regions: Object.fromEntries(
          regionIds.map((id) => [id, down.has(id) ? 'down' : 'up'] as const),
        ),
        ...(wayBack && {
          recovery: end
            ? Object.fromEntries(
                regionIds.map((id) => [id, end.back.has(id) ? 'up' : 'down']),
              )
            : null,
        }),
        violations,
        replay: `?${CHAOS_FAULT_KEY}=${encodeURIComponent(fault)}`,
      };
      return result;
    });
    rows.push(row);
    (options as { onRow?: (row: SweepRow) => void }).onRow?.(row);
  }

  const count = (outcome: BlastRadiusRow['outcome']) =>
    rows.filter((row) => row.outcome === outcome).length;
  const summary = {
    faults: rows.length,
    contained: count('contained'),
    violated: count('violated'),
    escaped: count('escaped'),
    unreached: count('unreached'),
  };
  return {
    ok:
      problemSet.size === 0 &&
      summary.faults > 0 &&
      summary.contained === summary.faults,
    sites,
    regions,
    problems: [...problemSet],
    rows,
    violations: rows.flatMap((row) => row.violations),
    summary,
  };
}

const notAvailable = (id: string) =>
  `"${id}" was not available with nothing broken; a region has to be available before a crash to be judged.`;

const notUp = (fault: string, ids: string[]) =>
  `Before "${fault}" was injected, "${ids.join('", "')}" was not up as in the baseline, so it was not judged.`;

/**
 * The regions of `row` that may be down because they were down before the
 * crash, so that nobody judged them. A report says that only in its problems.
 */
export function unjudged(row: SweepRow, problems: string[]): string[] {
  if (row.outcome === 'unreached') return [];
  const [start, end] = notUp(row.fault, ['\0']).split('\0') as [string, string];
  const late = problems
    .filter((text) => text.startsWith(start) && text.endsWith(end))
    .map((text) => `"${text.slice(start.length, -end.length)}"`);
  return Object.keys(row.regions).filter(
    (id) =>
      row.regions[id] === 'down' &&
      (problems.includes(notAvailable(id)) ||
        late.some((ids) => ids.includes(`"${id}"`))),
  );
}

/** Region ids must be unique on screen, so each loss has one name. */
export function checkUnique(
  regions: LiveRegion[],
  problems: { push(problem: string): void },
): void {
  const counts = new Map<string, number>();
  for (const { id } of regions) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const [id, count] of counts) {
    if (count > 1) {
      problems.push(
        `The region id "${id}" is on screen ${count} times; give each region its own id.`,
      );
    }
  }
}

/**
 * Injects `fault`. Under a test runner that sets IS_REACT_ACT_ENVIRONMENT,
 * the synchronous injection runs inside React's `act`, so the update it
 * causes does not warn. Returns false when no site of `fault` is on screen.
 */
function inject(recorder: Recorder, fault: string): boolean {
  const { act } = React as { act?: (callback: () => void) => unknown };
  const testing = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown })
    .IS_REACT_ACT_ENVIRONMENT;
  if (testing !== true || typeof act !== 'function') {
    return recorder.inject(fault);
  }
  let injected = false;
  act(() => {
    injected = recorder.inject(fault);
  });
  return injected;
}

/** The regions that are up now, before a crash or on the way back: on screen and available. */
function regionsUp(recorder: Recorder): LiveRegion[] {
  return [...recorder.regions.values()].filter((region) => region.available);
}

/**
 * Ends `fault`, has the app try again, and looks which of the regions that were
 * up before the crash (`upBefore`) are up again.
 */
async function comeBack(
  recorder: Recorder,
  fault: string,
  upBefore: LiveRegion[],
  options: RecoveryOptions,
  {
    problems,
    settle,
  }: {
    problems: { push(problem: string): void };
    settle: (recorder: Recorder, when: string) => Promise<void>;
  },
): Promise<{
  /** Ids of the regions that were up before the crash and are up again. */
  back: Set<string>;
  stuck: RecoveryViolation[];
  /** An error escaped every boundary on the way back. */
  crashed: boolean;
}> {
  const whileFailing = regionsUp(recorder);
  const escapes = recorder.escapes.length;
  recorder.lift();
  try {
    await options.recover(fault);
  } catch (error) {
    problems.push(
      `recover failed after "${fault}" crashed: ${firstLine(error)}`,
    );
  }
  await settle(recorder, `on the way back from "${fault}"`);
  const crash = recorder.escapes[escapes];
  if (crash) {
    problems.push(
      `While recovering from "${fault}", an error escaped every boundary, so the whole page went down: ${describeError(crash.error)}`,
    );
  }

  const up = regionsUp(recorder);
  // By id as well: a page may reuse a mounted region for another part.
  const has = (regions: LiveRegion[], { token, id }: LiveRegion) =>
    regions.some((region) => region.token === token && region.id === id);
  const named = (regions: LiveRegion[], id: string) =>
    regions.some((region) => region.id === id);
  // A fallback may show a region under the id of the lost one. Which of the two
  // is up now, nothing tells: React hands the stand-in's instance to the real
  // region when that takes its place in the tree, and mounts a new stand-in
  // when the page crashes again.
  const standIns = whileFailing.filter((region) => !has(upBefore, region));
  const back = new Set<string>();
  const stuck: RecoveryViolation[] = [];
  for (const region of upBefore) {
    const { id } = region;
    if (has(up, region) || (named(up, id) && !named(standIns, id))) {
      back.add(id);
    } else if (named(up, id)) {
      problems.push(
        `While "${fault}" was failing, a fallback showed a region "${id}" too, so nobody can tell whether the real one came back; give the stand-in an id of its own.`,
      );
    } else if (!stuck.some((violation) => violation.region === id)) {
      const message = has(whileFailing, region)
        ? `"${id}" survived the crash of "${fault}", but was lost while recovering.`
        : `"${id}" went down when "${fault}" crashed, and did not come back.`;
      stuck.push({ fault, region: id, kind: 'stuck', message });
    }
  }
  return { back, stuck, crashed: crash !== undefined };
}

/**
 * Judges one fault against the regions that were up before it.
 *
 * A region may go down when it has the fault's id, holds the place
 * the fault was thrown, or sits inside the fault's site; and, from there, when
 * a region it sits inside or requires went down as allowed. Any other loss is
 * `spread`, reported once at its source. A region that stayed
 * up while a region it requires went down is `half-alive`.
 */
function judge(
  fault: string,
  before: LiveRegion[],
  gone: LiveRegion[],
  faultScopes: Scope[],
): BlastRadiusViolation[] {
  const holders = new Set(
    faultScopes.flatMap((scope) =>
      scope.filter((entry) => entry.kind === 'region').map((entry) => entry.id),
    ),
  );
  const allowedIds = new Set<string>();
  const allowed = new Set<LiveRegion>();
  for (let changed = true; changed;) {
    changed = false;
    for (const region of gone) {
      if (allowed.has(region)) continue;
      const ok =
        region.id === fault ||
        holders.has(region.id) ||
        region.scope.some((entry) =>
          entry.kind === 'site' ? entry.id === fault : allowedIds.has(entry.id),
        ) ||
        region.requires.some((id) => allowedIds.has(id));
      if (ok) {
        allowed.add(region);
        allowedIds.add(region.id);
        changed = true;
      }
    }
  }

  const lost = gone.filter((region) => !allowed.has(region));
  const lostIds = new Set(lost.map((region) => region.id));
  // Each loss is reported once, at its source. A lost region that sits
  // inside another lost region, or requires one, could not have stayed up, so
  // it is explained by that region, which carries the violation. When
  // explanations lead back to the region itself (a cycle), it is reported.
  const explainers = (id: string) =>
    new Set(
      lost
        .filter((region) => region.id === id)
        .flatMap((region) => [
          ...region.scope
            .filter((entry) => entry.kind === 'region')
            .map((entry) => entry.id),
          ...region.requires,
        ])
        .filter((other) => other !== id && lostIds.has(other)),
    );
  const leadsTo = (from: string, to: string) => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const id = stack.pop()!;
      if (id === to) return true;
      if (!seen.has(id)) {
        seen.add(id);
        stack.push(...explainers(id));
      }
    }
    return false;
  };
  const explained = (id: string) =>
    [...explainers(id)].some((other) => !leadsTo(other, id));
  const downIds = new Set(gone.map((region) => region.id));
  const violations: BlastRadiusViolation[] = [];
  const reported = new Set<string>();
  for (const region of before) {
    if (reported.has(region.id)) continue;
    if (lost.includes(region)) {
      if (!explained(region.id)) {
        reported.add(region.id);
        violations.push({
          fault,
          region: region.id,
          kind: 'spread',
          message: `"${region.id}" went down although "${fault}" is outside it.`,
        });
      }
    } else if (!downIds.has(region.id)) {
      const requiredDown = region.requires.filter((id) => downIds.has(id));
      if (requiredDown.length) {
        reported.add(region.id);
        violations.push({
          fault,
          region: region.id,
          kind: 'half-alive',
          message: `"${region.id}" stayed up while "${requiredDown.join('", "')}", which it requires, was down.`,
        });
      }
    }
  }
  return violations;
}

/** The distinct ids of `nodes`, each after the sites and regions it sits inside, siblings in tree order. */
export function idsInTreeOrder(
  nodes: Array<{ id: string; scope: Scope }>,
  kind: 'site' | 'region',
  recorder: Recorder,
): string[] {
  // Effects commit children before parents and earlier siblings (with their
  // subtrees) before later ones, so comparing first-commit order along each
  // path from the root gives tree order.
  const orderOf = (entry: { kind: string; id: string }) =>
    recorder.order.get(`${entry.kind}:${entry.id}`) ?? -1;
  const first = new Map<string, { id: string; scope: Scope }>();
  for (const node of nodes) if (!first.has(node.id)) first.set(node.id, node);
  const path = (node: { id: string; scope: Scope }) => [
    ...node.scope.map(orderOf),
    orderOf({ kind, id: node.id }),
  ];
  return [...first.values()]
    .sort((a, b) => {
      const pa = path(a);
      const pb = path(b);
      for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
        if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
      }
      return pa.length - pb.length;
    })
    .map((node) => node.id);
}

/**
 * Resolves once nothing has changed for `quietMs` and for a few polls in a
 * row, or false at `timeoutMs`. Counting polls matters: after a slow render
 * the first timer fires late, after the commit but before React flushes
 * effects, and elapsed time alone would call that quiet.
 */
async function waitForQuiet(
  recorder: Recorder,
  quietMs: number,
  timeoutMs: number,
): Promise<boolean> {
  const poll = startPolling();
  let seen = recorder.version;
  let quietSince = 0;
  let quietPolls = 0;
  for (;;) {
    const now = await poll();
    if (recorder.version !== seen) {
      seen = recorder.version;
      quietSince = now;
      quietPolls = 0;
    } else if (++quietPolls >= 3 && now - quietSince >= quietMs) {
      return true;
    }
    if (now >= timeoutMs) return false;
  }
}

/**
 * Each call waits 10 ms and says how many are over since the start. It does not
 * read the date, which a test may hold still or move on. A test may also hold
 * `performance` still, or move the timers by hand without it, but a wait that
 * is over has taken its 10 ms.
 */
export function startPolling(): () => Promise<number> {
  let passed = 0;
  let last = performance.now();
  return async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const now = performance.now();
    passed += Math.max(10, now - last);
    last = now;
    return passed;
  };
}

export function describeError(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}

/** The error in one line: Testing Library prints the whole page after the first. */
export function firstLine(error: unknown): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message.trim()}`
      : String(error).trim();
  return text.split('\n', 1)[0]!;
}
