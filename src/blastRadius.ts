import {
  Component,
  createElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ExperimentContext,
  Recorder,
  type RecordedNode,
  type Scope,
} from './experiment';
import { CHAOS_FAULT_KEY } from './location';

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
   * Fault ids to inject besides the sites the sweep discovers, such as a site
   * that renders only after a click. A fault that never fires is reported as
   * unreached, so listing the sites you expect also guards against one that
   * quietly stopped rendering.
   */
  faults?: readonly string[] | undefined;
  /**
   * Waits for the app to settle after each mount. By default the sweep waits
   * until no site or region has changed for `quietMs`.
   */
  settle?: (() => Promise<void>) | undefined;
  /** How long nothing may change before a mount counts as settled. Default 50. */
  quietMs?: number | undefined;
  /** The longest the default wait lasts per mount. Default 2000. */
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
 * - `spread`: the region went down although the fault was outside it and
 *   nothing it requires went down. A boundary is missing or too high.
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
   * - `contained`: the fault fired and every hypothesis held.
   * - `violated`: the fault fired and at least one hypothesis broke.
   * - `unreached`: the fault never fired (its site did not render), so this
   *   row proves nothing. It is never counted as a pass.
   */
  outcome: 'contained' | 'violated' | 'unreached';
  /** Region id to `up` or `down` once the app settled with this fault. */
  regions: Record<string, 'up' | 'down'>;
  /** True when no boundary in the app caught the error, so the whole app went down. */
  escaped: boolean;
  violations: BlastRadiusViolation[];
  /** A query string that replays this fault, read by `readChaosFaultsFromLocation()`. */
  replay: string;
}

export interface BlastRadiusReport {
  /** True only when the baseline was healthy, every fault fired and no hypothesis broke. */
  ok: boolean;
  /** Chaos sites found by rendering the app once with chaos on and no faults, in tree order. */
  sites: string[];
  /** Steady regions that were up in that render, in tree order. */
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
    unreached: number;
  };
}

/** Renders nothing once an error escapes every boundary in the app, and records it. */
class ExperimentRoot extends Component<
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
 * Measures the blast radius of every chaos site in `app`. It renders the app
 * once with chaos on and no faults to discover the sites and the steady
 * regions, then mounts it again once per site with only that site failing, and
 * records which regions survived.
 *
 * Each region is expected to survive every fault outside it. It may go down
 * with a fault inside it, a site it sits inside, a site with its own id, a
 * region it sits inside, or a region it `requires`; when a region it requires
 * is down, it must be down too. Pass the app without your own `ChaosProvider` switch: the experiment
 * turns every site on and decides which one fails.
 */
export async function runBlastRadius(
  app: ReactElement,
  options: BlastRadiusOptions,
): Promise<BlastRadiusReport> {
  const quietMs = options.quietMs ?? 50;
  const timeoutMs = options.timeoutMs ?? 2000;
  const problems: string[] = [];
  const render = async (faults: readonly string[]) => {
    const recorder = new Recorder(faults);
    const unmount = await options.mount(
      createElement(
        ExperimentContext.Provider,
        { value: recorder },
        createElement(ExperimentRoot, { recorder }, app),
      ),
    );
    try {
      if (options.settle) await options.settle();
      else if (!(await waitForQuiet(recorder, quietMs, timeoutMs))) {
        problems.push(
          `The app was still changing after ${timeoutMs} ms ${faults.length ? `with "${faults[0]}" failing` : 'with no faults'}; raise timeoutMs.`,
        );
      }
      // Read before unmounting, which takes every region down.
      const up = new Set(
        [...recorder.regions.values()]
          .filter((region) => region.mounted > 0)
          .map((region) => region.id),
      );
      return { recorder, up };
    } finally {
      if (typeof unmount === 'function') unmount();
      else unmount.unmount();
    }
  };

  const { recorder: baseline, up: baselineUp } = await render([]);
  if (baseline.escaped) {
    problems.push(
      `The app crashed with no faults injected: ${describeError(baseline.escaped.error)}`,
    );
  }
  const sites = inTreeOrder([...baseline.sites.values()], baseline);
  const regionNodes = inTreeOrder(
    [...baseline.regions.values()].filter((region) =>
      baselineUp.has(region.id),
    ),
    baseline,
  );
  const regions: BlastRadiusRegion[] = regionNodes.map((region) => ({
    id: region.id,
    requires: [...region.requires],
  }));
  const regionIds = new Set(regions.map((region) => region.id));
  if (sites.length === 0) {
    problems.push('No chaos sites rendered, so there was nothing to inject.');
  }
  if (regions.length === 0) {
    problems.push(
      'No <SteadyState> regions rendered, so nothing was measured.',
    );
  }
  for (const region of regions) {
    for (const required of region.requires) {
      if (!regionIds.has(required)) {
        problems.push(
          `"${region.id}" requires "${required}", which is not a region that rendered.`,
        );
      }
    }
  }

  const faults = [
    ...new Set([...sites.map((site) => site.id), ...(options.faults ?? [])]),
  ];
  const rows: BlastRadiusRow[] = [];
  for (const fault of faults) {
    const { recorder, up } = await render([fault]);
    const states: Record<string, 'up' | 'down'> = {};
    for (const region of regions) {
      states[region.id] = up.has(region.id) ? 'up' : 'down';
    }
    const reached = recorder.fired.has(fault);
    const violations = reached
      ? judge(
          fault,
          baseline.sites.get(fault)?.scope,
          regionNodes,
          regions,
          states,
        )
      : [];
    const row: BlastRadiusRow = {
      fault,
      outcome: !reached
        ? 'unreached'
        : violations.length
          ? 'violated'
          : 'contained',
      regions: states,
      escaped: recorder.escaped !== undefined,
      violations,
      replay: `?${CHAOS_FAULT_KEY}=${encodeURIComponent(fault)}`,
    };
    rows.push(row);
    options.onRow?.(row);
  }

  const count = (outcome: BlastRadiusRow['outcome']) =>
    rows.filter((row) => row.outcome === outcome).length;
  const summary = {
    faults: rows.length,
    contained: count('contained'),
    violated: count('violated'),
    unreached: count('unreached'),
  };
  return {
    ok:
      problems.length === 0 &&
      summary.faults > 0 &&
      summary.contained === summary.faults,
    sites: sites.map((site) => site.id),
    regions,
    problems,
    rows,
    violations: rows.flatMap((row) => row.violations),
    summary,
  };
}

function judge(
  fault: string,
  faultScope: Scope | undefined,
  regionNodes: RecordedNode[],
  regions: BlastRadiusRegion[],
  states: Record<string, 'up' | 'down'>,
): BlastRadiusViolation[] {
  const violations: BlastRadiusViolation[] = [];
  regions.forEach((region, index) => {
    const node = regionNodes[index]!;
    const requiredDown = region.requires.filter((id) => states[id] === 'down');
    if (states[region.id] === 'up') {
      if (requiredDown.length) {
        violations.push({
          fault,
          region: region.id,
          kind: 'half-alive',
          message: `"${region.id}" stayed up while "${requiredDown.join('", "')}", which it requires, was down.`,
        });
      }
      return;
    }
    const related =
      fault === region.id ||
      node.scope.some((entry) => entry.kind === 'site' && entry.id === fault) ||
      (faultScope ?? []).some(
        (entry) => entry.kind === 'region' && entry.id === region.id,
      );
    // A region inside a region that went down could not have stayed up; any
    // violation belongs to the outer one.
    const insideDown = node.scope.some(
      (entry) => entry.kind === 'region' && states[entry.id] === 'down',
    );
    if (!related && !insideDown && requiredDown.length === 0) {
      violations.push({
        fault,
        region: region.id,
        kind: 'spread',
        message: `"${region.id}" went down although "${fault}" is outside it.`,
      });
    }
  });
  return violations;
}

/** Sorts nodes so each follows the sites and regions it sits inside, siblings in tree order. */
function inTreeOrder<T extends RecordedNode>(
  nodes: T[],
  recorder: Recorder,
): T[] {
  // Effects commit children before parents and earlier siblings (with their
  // subtrees) before later ones, so comparing commit order along each path
  // from the root gives tree order.
  const orderOf = (entry: Scope[number]) =>
    (entry.kind === 'site' ? recorder.sites : recorder.regions).get(entry.id)
      ?.order ?? -1;
  const path = (node: RecordedNode) => [...node.scope.map(orderOf), node.order];
  return [...nodes].sort((a, b) => {
    const pa = path(a);
    const pb = path(b);
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
    }
    return pa.length - pb.length;
  });
}

/**
 * Resolves once no site or region has changed for `quietMs` and for a few
 * polls in a row, or false at `timeoutMs`. Counting polls matters: after a
 * slow render the first timer fires late, after the commit but before React
 * flushes effects, and elapsed time alone would call that quiet.
 */
async function waitForQuiet(
  recorder: Recorder,
  quietMs: number,
  timeoutMs: number,
): Promise<boolean> {
  const start = Date.now();
  let seen = recorder.version;
  let quietSince = start;
  let quietPolls = 0;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const now = Date.now();
    if (recorder.version !== seen) {
      seen = recorder.version;
      quietSince = now;
      quietPolls = 0;
    } else if (++quietPolls >= 3 && now - quietSince >= quietMs) {
      return true;
    }
    if (now - start >= timeoutMs) return false;
  }
}

function describeError(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}
