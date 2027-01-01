import { Component, createElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import {
  CONDITION_IDS,
  isTextual,
  planCell,
  rowFields,
  type CellPlan,
} from './conditions';
import {
  allows,
  cssEscape,
  detectLayout,
  generatedTexts,
  looksMadeUp,
  normalize,
  relativeRect,
  selectorOf,
  snippet,
  textSizes,
  visibleEvidence,
  type Detected,
} from './detect';
import { replayQuery } from './location';
import { changesIn, textFrom } from './rows';
import { isOwnChange, WATCHED, zoomText, type TextZoom } from './textZoom';
import type {
  ConditionId,
  GalleryCase,
  GalleryCell,
  GalleryFinding,
  GalleryOptions,
  GalleryRect,
  GalleryReport,
} from './types';

export const DEFAULT_SEED = 'react-chaos';

const NO_LAYOUT =
  'the container has no layout (0 px wide), so nothing was measured: run the gallery in a real browser (Vitest browser mode, Playwright), not jsdom or happy-dom';

/** A cell left mounted for `<Gallery>`, with its result. */
export interface MountedCell {
  cell: GalleryCell;
  unmount(): void;
}

export interface CellRun {
  plan: CellPlan;
  seed: string;
  options: GalleryOptions;
  /** What the case's base cell measured, for comparison. */
  base?: BaseInfo | undefined;
  /** Once it says so, nobody needs the result: the cell is not waited for. */
  dropped?: (() => boolean) | undefined;
}

/** Measured in a case's base cell and compared against in its other cells. */
export interface BaseInfo {
  /** Each visible piece of text and its font size, for font-200. */
  sizes: { text: string; size: number }[];
  /** Finding keys, so the same breakage elsewhere counts once. */
  keys: Set<string>;
  /** Image slots the base cell rendered as an <img> with its URL, so the prop is wired. */
  images: Set<string>;
  /** What the base cell showed only in the `alt` of an image slot's <img>. */
  inAlt: InAlt;
  /** Data slots whose rows the base cell showed, so the prop is wired. */
  rows: Set<string>;
}

interface InAlt {
  /** Text slots whose value was nowhere else. */
  slots: Set<string>;
  /** The text that the cell drew, also from CSS. */
  texts: string[];
  /** Its other titles, labels and form values. */
  attributes: string[];
}

/**
 * Renders every case under every condition, one cell at a time, in a real
 * browser, and reports what broke. Each cell is mounted, left to settle
 * (fonts, images, effects), checked by the detectors, and unmounted.
 *
 * ```ts
 * const report = await runGallery(cases, { seed: 'kiln-ui' });
 * expect(report.ok, formatGallery(report)).toBe(true);
 * ```
 */
export async function runGallery(
  cases: readonly GalleryCase[],
  options: GalleryOptions = {},
): Promise<GalleryReport> {
  const host =
    options.container ??
    document.body.appendChild(document.createElement('div'));
  try {
    return await sweep(cases, options, async (run) => {
      const mounted = await mountCell(run, host);
      mounted.unmount();
      return mounted.cell;
    });
  } finally {
    if (!options.container) host.remove();
  }
}

/**
 * Plans the matrix and runs `runCell` on each cell, row by row. Shared by
 * `runGallery` and `<Gallery>`. Once `opened` names a case, its base cell is
 * the next: the cell that someone opened is compared with it. The report has
 * the cells in their places all the same.
 */
export async function sweep(
  cases: readonly GalleryCase[],
  options: GalleryOptions,
  runCell: (run: CellRun) => Promise<GalleryCell>,
  opened?: () => string | undefined,
): Promise<GalleryReport> {
  const seed = options.seed ?? DEFAULT_SEED;
  const { conditions, problems } = resolveConditions(cases, options.conditions);
  const rows = cases.map((caseDef) => ({
    caseDef,
    base: undefined as CellRun['base'],
    cells: [] as GalleryCell[],
  }));
  const todo = rows.flatMap((row) =>
    conditions.map((condition) => ({ row, condition })),
  );
  while (todo.length) {
    if (options.signal?.aborted)
      throw options.signal.reason ?? new Error('aborted');
    const id = opened?.();
    const next = todo.findIndex(
      ({ row, condition }) => condition === 'base' && row.caseDef.id === id,
    );
    const { row, condition } = todo.splice(Math.max(next, 0), 1)[0]!;
    const plan = planCell(row.caseDef, condition, seed);
    const run: CellRun = { plan, seed, options, base: row.base };
    const cell = plan.applies ? await runCell(run) : skipped(plan, seed);
    if (condition === 'base') row.base = (cell as BaseCell).baseInfo;
    delete (cell as BaseCell).baseInfo;
    row.cells.push(cell);
    options.onCell?.(cell);
  }
  const cells = rows.flatMap((row) => row.cells);
  if (cells.some((cell) => cell.unreached.includes(NO_LAYOUT)))
    problems.push(`No layout engine: ${NO_LAYOUT}.`);
  return buildReport(seed, cases, conditions, cells, problems);
}

type BaseCell = GalleryCell & { baseInfo?: BaseInfo | undefined };

/** The base measurements a just-checked base cell carries (until `sweep` takes them). */
export function baseInfoOf(cell: GalleryCell): BaseInfo | undefined {
  return (cell as BaseCell).baseInfo;
}

/** Checks the cases and condition list, and puts `base` first. */
export function resolveConditions(
  cases: readonly GalleryCase[],
  requested: readonly ConditionId[] | undefined,
): { conditions: ConditionId[]; problems: string[] } {
  const problems: string[] = [];
  const known = new Set<string>(CONDITION_IDS);
  const asked = requested ?? CONDITION_IDS;
  for (const id of asked)
    if (!known.has(id)) problems.push(`Unknown condition "${id}".`);
  const conditions: ConditionId[] = ['base'];
  for (const id of asked)
    if (known.has(id) && !conditions.includes(id)) conditions.push(id);
  if (!cases.length) problems.push('The gallery has no cases.');
  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.id))
      problems.push(`Two cases share the id "${c.id}"; give one an \`id\`.`);
    seen.add(c.id);
    for (const slot of c.text)
      if (typeof c.base[slot] !== 'string')
        problems.push(
          `Case "${c.id}": text slot "${slot}" has no string in its base props.`,
        );
    for (const slot of c.data)
      if (!Array.isArray(c.base[slot]) || !(c.base[slot] as unknown[]).length)
        problems.push(
          `Case "${c.id}": data slot "${slot}" needs a non-empty array in its base props.`,
        );
    const fields = rowFields(c);
    for (const name of c.keep ?? [])
      if (!fields.has(name))
        problems.push(
          `Case "${c.id}": keep names "${name}", but no row in its data slots has that field.`,
        );
  }
  return { conditions, problems };
}

function skipped(plan: CellPlan, seed: string): GalleryCell {
  return {
    case: plan.case.id,
    condition: plan.condition,
    status: 'n/a',
    width: plan.width,
    findings: [],
    unreached: [],
    values: {},
    replay: replayQuery(seed, plan.case.id, plan.condition),
  };
}

/** Catches a crash in one cell and shows it in place of the component. */
class CellBoundary extends Component<
  { onError: (error: unknown) => void; children?: ReactNode },
  { error: unknown }
> {
  override state: { error: unknown } = { error: undefined };
  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Unknown error') };
  }
  override componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  override render() {
    if (this.state.error === undefined) return this.props.children;
    return createElement(
      'div',
      {
        'data-chaos-crash': '',
        style: {
          padding: '10px 12px',
          border: '1px dashed #d43d2f',
          borderRadius: 8,
          background: '#fff4f2',
          color: '#9f2a1f',
          font: '12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace',
          overflowWrap: 'anywhere',
        },
      },
      `💥 ${messageOf(this.state.error)}`,
    );
  }
}

/** What a cell renders. */
function cellNode({ plan, options }: CellRun): ReactNode {
  const node = createElement(plan.case.component, plan.props);
  const info = { case: plan.case.id, condition: plan.condition };
  return options.wrap ? options.wrap(node, info) : node;
}

/**
 * Mounts one cell into `host`, waits for it to settle, and checks it.
 * The caller unmounts it; `<Gallery>` keeps it on screen until then.
 *
 * The cell owns everything it sets up until it returns: on any failure (a
 * throwing `wrap`, a rejecting axe) it restores `console.error`, unmounts
 * its root, removes its listener and its container, and rethrows.
 */
export async function mountCell(
  run: CellRun,
  host: HTMLElement,
): Promise<MountedCell> {
  const { plan, options } = run;
  const doc = host.ownerDocument;
  const container = doc.createElement('div');
  container.setAttribute(
    'data-chaos-cell',
    `${plan.case.id}/${plan.condition}`,
  );
  Object.assign(container.style, {
    position: 'relative',
    display: 'flow-root',
    boxSizing: 'content-box',
    width: `${plan.width}px`,
    padding: '0',
    margin: '0',
  });
  if (plan.dir) container.dir = plan.dir;

  const errors: unknown[] = [];
  const logged: string[] = [];
  const images: ImageEvidence = { failed: new Set(), diverted: new Set() };
  const onImageError = (event: Event) => {
    const target = event.target as HTMLImageElement | null;
    if (target?.tagName !== 'IMG' || !target.currentSrc) return;
    // Only the resource the browser actually selected failed. If that was a
    // srcset candidate, the src was never tried: remember it as diverted,
    // since an onError fallback may remove the <img> before it is checked.
    const selected = absoluteUrl(target.currentSrc, doc);
    images.failed.add(selected);
    const src = target.getAttribute('src');
    if (src && absoluteUrl(src, doc) !== selected)
      images.diverted.add(absoluteUrl(src, doc));
  };
  let root: Root | undefined;
  let zoom: TextZoom | undefined;
  const dispose = () => {
    container.removeEventListener('error', onImageError, true);
    zoom?.remove();
    root?.unmount();
    root = undefined;
    container.remove();
  };

  try {
    container.addEventListener('error', onImageError, true);
    host.appendChild(container);
    if (plan.fontScale !== 1 && hasLayout(container))
      zoom = zoomText(container, plan.fontScale);
    const mount = () => {
      const node = cellNode(run);
      const mounted = (root = createRoot(container, {
        // React 19 reports caught errors here; the boundary records them.
        onCaughtError: () => {},
      } as Parameters<typeof createRoot>[1]));
      // console.error is intercepted only while the cell mounts, which is
      // synchronous (render, layout effects and the effects of this sync
      // render), so nothing else on the page can log into it, and it is
      // restored before any await.
      const originalError = console.error;
      console.error = (...args: unknown[]) => {
        logged.push(formatConsole(args));
      };
      try {
        flushSync(() => {
          mounted.render(
            createElement(
              CellBoundary,
              { onError: (e) => errors.push(e) },
              node,
            ),
          );
        });
      } finally {
        console.error = originalError;
      }
    };
    within(zoom, mount);
    const settled = await settle(
      container,
      options.quietMs ?? 50,
      options.timeoutMs ?? 2000,
      run.dropped,
    );
    container.removeEventListener('error', onImageError, true);
    const cell = await check(run, container, {
      errors,
      logged,
      images,
      settled,
      zoom,
    });
    zoom?.relax();
    return { cell, unmount: dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

/**
 * The ids in a cell that were made up while it mounted, though they look
 * hand-written, such as `mantine-hxrsbtois`. To find them, the cell is
 * rendered again, but only to text: nothing is mounted, so no effect runs and
 * no image loads. An id that is in the text is hand-written. One that is not
 * is made up if the element in its place has an id that is made up: it is from
 * useId, or it is another each time.
 */
async function madeUpIds(
  run: CellRun,
  container: HTMLElement,
): Promise<Set<string>> {
  const madeUp = new Set<string>();
  // Only here, so that a page with a <Gallery> does not load it for nothing.
  const { renderToStaticMarkup } = await import('react-dom/server');
  const render = () => {
    const template = container.ownerDocument.createElement('template');
    // With a digit in it, every id from useId looks made up.
    const options = { identifierPrefix: 'chaos0' };
    template.innerHTML = renderToStaticMarkup(cellNode(run), options);
    return template.content;
  };
  // React moves these to the <head>, or adds some for the images.
  const children = (el: ParentNode) =>
    Array.from(el.children).filter(
      (child) => !/^(LINK|META|TITLE|STYLE|SCRIPT)$/.test(child.tagName),
    );
  const inPlaceOf = (el: Element, root: ParentNode): Element | undefined => {
    const parent = el.parentElement!;
    const other = parent === container ? root : inPlaceOf(parent, root);
    return other && children(other)[children(parent).indexOf(el)];
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    const text = render();
    const again = render();
    for (const el of container.querySelectorAll('[id]')) {
      if (!el.id || text.querySelector(`#${cssEscape(el.id)}`)) continue;
      const other = inPlaceOf(el, text);
      if (
        other?.id &&
        other.tagName === el.tagName &&
        (looksMadeUp(other.id) || inPlaceOf(el, again)?.id !== other.id)
      )
        madeUp.add(el.id);
    }
  } catch {
    // It renders only in a page. Then nothing is known, and the ids are kept.
  } finally {
    console.error = originalError;
  }
  return madeUp;
}

interface Settled {
  /** True when fonts, images and the DOM were all done before the timeout. */
  done: boolean;
  /** What was still pending at the timeout. */
  waiting: string[];
  timeoutMs: number;
}

/**
 * Waits until nothing in the container has changed for `quietMs` and every
 * font and image is done. Throws as soon as the cell is dropped.
 */
async function settle(
  container: HTMLElement,
  quietMs: number,
  timeoutMs: number,
  dropped: CellRun['dropped'],
): Promise<Settled> {
  const start = performance.now();
  let last = start;
  let mutations = 0;
  const observer = new MutationObserver((records) => {
    if (!records.some(isOwnChange)) return;
    last = performance.now();
    mutations++;
  });
  observer.observe(container, WATCHED);
  const pending = (now: number) => {
    const waiting: string[] = [];
    const fonts = container.ownerDocument.fonts;
    if (fonts && fonts.status !== 'loaded')
      waiting.push('a webfont was still loading');
    const images = Array.from(container.querySelectorAll('img')).filter(
      (img) => !img.complete,
    ).length;
    if (images)
      waiting.push(
        `${images} image${images === 1 ? ' was' : 's were'} still loading`,
      );
    if (now - last < quietMs) waiting.push('the DOM was still changing');
    return waiting;
  };
  try {
    await frame();
    for (;;) {
      await frame();
      if (dropped?.()) throw new Error('react-chaos: the cell was dropped');
      let now = performance.now();
      let waiting = pending(now);
      if (!waiting.length) {
        // Looks ready: watch one more frame, and accept only if nothing
        // changed in it and it is still ready right before measuring.
        const before = mutations;
        await frame();
        now = performance.now();
        waiting = pending(now);
        if (mutations !== before && !waiting.length)
          waiting = ['the DOM was still changing'];
        if (!waiting.length) return { done: true, waiting: [], timeoutMs };
      }
      if (now - start > timeoutMs) return { done: false, waiting, timeoutMs };
    }
  } finally {
    observer.disconnect();
  }
}

function frame(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(finish, 0));
    setTimeout(finish, 50); // rAF does not fire in a hidden tab
  });
}

interface Recorded {
  errors: unknown[];
  logged: string[];
  images: ImageEvidence;
  settled: Settled;
  zoom: TextZoom | undefined;
}

/** Runs `task` with the page's root enlarged, if the cell is zoomed. */
function within(zoom: TextZoom | undefined, task: () => void): void {
  if (zoom) zoom.at(task);
  else task();
}

function hasLayout(container: HTMLElement): boolean {
  return container.getBoundingClientRect().width > 0;
}

async function check(
  run: CellRun,
  container: HTMLElement,
  recorded: Recorded,
): Promise<BaseCell> {
  const { plan, seed, options, base } = run;
  const { zoom } = recorded;
  const replay = replayQuery(seed, plan.case.id, plan.condition);
  const detected: Detected[] = [];
  const unreached: string[] = [];
  const shownRows = new Set<string>();
  const inAlt: InAlt = { slots: new Set(), texts: [], attributes: [] };
  let sizes: BaseInfo['sizes'] = [];
  const rects = new Map<Detected, GalleryRect>();
  let error: string | undefined;

  const laidOut = hasLayout(container);
  if (!laidOut) {
    unreached.push(NO_LAYOUT);
  } else if (recorded.errors.length) {
    const first = recorded.errors[0];
    error =
      first instanceof Error
        ? `${first.message}\n${first.stack ?? ''}`.trim()
        : String(first);
    detected.push({
      kind: 'crash',
      element: container,
      detail: `rendering threw: ${messageOf(first)}`,
      fingerprint: messageOf(first),
      texts: () => [[messageOf(first)]],
    });
  } else {
    if (!recorded.settled.done)
      unreached.push(
        `did not settle within ${recorded.settled.timeoutMs} ms (${recorded.settled.waiting.join(', ')}), so the layout measured may not be the final one; raise timeoutMs or fix what never finishes`,
      );
    within(zoom, () => {
      detected.push(...detectLayout(container));
      detected.push(
        ...reach(plan, container, recorded.images, unreached, {
          base,
          shownRows,
          inAlt,
        }),
      );
      if (plan.condition === 'base' || plan.condition === 'font-200')
        sizes = textSizes(container);
      for (const d of detected)
        rects.set(d, relativeRect(container, d.element, d.box));
    });
    if (recorded.logged.length)
      detected.push({
        kind: 'console-error',
        element: container,
        detail: `console.error${
          recorded.logged.length > 1 ? ` (${recorded.logged.length} calls)` : ''
        }: ${snippet(recorded.logged[0]!, 160)}`,
        fingerprint: recorded.logged[0]!,
        texts: () => [[recorded.logged[0]!]],
      });
    if (options.axe) detected.push(...(await runAxe(options, container)));
  }

  if (
    plan.condition === 'font-200' &&
    laidOut &&
    !error &&
    base?.sizes.length
  ) {
    const reason = fontDidNotGrow(base.sizes, sizes);
    if (reason) unreached.push(reason);
  }

  const selectors = (uses?: (id: string) => boolean) =>
    detected.map((d) => selectorOf(container, d.element, uses));
  const used = new Set<string>();
  let names = selectors((id) => !!used.add(id));
  if (used.size) {
    const madeUp = await madeUpIds(run, container);
    if (madeUp.size) names = selectors((id) => !madeUp.has(id));
  }

  // One finding per kind, rule and element: a rule broken by 500 rows' links
  // is one finding "(and 499 more like it)", not 500. Crashes and console
  // errors also key on their message, so a different error is not "as in base".
  const groups = new Map<
    string,
    { d: Detected; selector: string; count: number }
  >();
  for (const [i, d] of detected.entries()) {
    const selector = names[i]!;
    const key = findingKey(d.kind, d.rule, selector, d.fingerprint);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { d, selector, count: 1 });
  }
  const findings: GalleryFinding[] = [...groups].map(
    ([key, { d, selector, count }]) => ({
      case: plan.case.id,
      condition: plan.condition,
      kind: d.kind,
      selector,
      rect: rects.get(d) ?? relativeRect(container, d.element, d.box),
      detail:
        count > 1 ? `${d.detail} (and ${count - 1} more like it)` : d.detail,
      ...(d.rule ? { rule: d.rule } : {}),
      ...fromRows(plan, d),
      inBase: plan.condition !== 'base' && (base?.keys.has(key) ?? false),
      replay,
    }),
  );

  // Other text in place of an image's address breaks the image.
  const hint = findings.some(
    (f) => (f.kind === 'crash' || f.kind === 'broken-image') && !f.inBase,
  )
    ? keepHint(plan)
    : undefined;
  const cell: BaseCell = {
    case: plan.case.id,
    condition: plan.condition,
    status: findings.length
      ? 'broken'
      : unreached.length
        ? 'unreached'
        : 'clean',
    width: plan.width,
    findings,
    unreached,
    values: plan.values,
    ...(error ? { error } : {}),
    ...(hint ? { hint } : {}),
    replay,
  };
  if (plan.condition === 'base')
    cell.baseInfo = {
      sizes,
      images:
        laidOut && !error ? renderedImageSlots(plan, container) : new Set(),
      inAlt,
      rows: shownRows,
      keys: new Set(groups.keys()),
    };
  return cell;
}

/** What a finding has to do with the case's rows. Of 500 rows, their number says more. */
function fromRows(plan: CellPlan, d: Detected): { rows?: string } {
  if (plan.condition === 'huge-data') return {};
  const rows =
    textFrom(plan, d.texts?.() ?? []) ??
    (/^(crash|console-error|broken-image)$/.test(d.kind)
      ? changesIn(plan)
      : undefined);
  return rows ? { rows } : {};
}

/**
 * How to leave a field of the rows alone, for someone who has not done so yet.
 * A date in `keep` does not count: it would be left alone anyway.
 */
function keepHint({ case: c, condition }: CellPlan): string | undefined {
  const replaced = [...rowFields(c)].flatMap(([name, text]) =>
    text ? [name] : [],
  );
  const kept = replaced.some((name) => c.keep?.includes(name));
  if (!isTextual(condition) || kept || !replaced.length) return undefined;
  // Only a lone field goes into the example. With more, one may hold text that
  // people write, and whoever copied them all would hide a real fault.
  const [only] = replaced.length === 1 ? replaced : [];
  const last = replaced.pop();
  const names = replaced.length ? `${replaced.join(', ')} and ${last}` : last;
  return [
    `add keep: ['${only ?? 'fieldName'}'] to the case if ${only ?? 'a field'} holds codes, numbers or links.`,
    `The text in ${names} was replaced.`,
    'If the component breaks on text that people can write, mend it.',
  ].join('\n');
}

/**
 * Compares text run by run with the base cell: font-200 doubles the root's
 * and the container's font size, so text sized in px cannot grow. Returns the
 * reason the cell proves nothing, or undefined when every piece grew.
 */
function fontDidNotGrow(
  before: { text: string; size: number }[],
  after: { text: string; size: number }[],
): string | undefined {
  const pairs =
    before.length === after.length
      ? before.map((b, i) => [b, after[i]!] as const)
      : [
          [
            {
              text: 'the largest text',
              size: Math.max(...before.map((b) => b.size)),
            },
            { text: '', size: Math.max(0, ...after.map((a) => a.size)) },
          ] as const,
        ];
  const stuck = pairs.filter(([b, a]) => b.size > 0 && a.size < b.size * 1.5);
  if (!stuck.length) return undefined;
  const [b, a] = stuck[0]!;
  const what =
    before.length === after.length
      ? `${pairs.length === 1 ? 'The text' : `${stuck.length} of ${pairs.length} pieces of text`} did not grow: “${b.text}” ${a.size === b.size ? `stayed ${b.size}px` : `went from ${b.size}px to ${a.size}px`}${stuck.length > 1 ? ` (and ${stuck.length - 1} more)` : ''}`
      : `the largest text did not grow (${b.size}px → ${a.size}px)`;
  return `${what}. font-200 doubles the font size of the page's root and of the container, so only text sized in rem, em or % grows, as with a reader's own font size setting; size it in rem or em, or skip font-200 for this case`;
}

/** Image slots whose URL an <img> in the container is actually showing. */
function renderedImageSlots(
  plan: CellPlan,
  container: HTMLElement,
): Set<string> {
  const shown = new Set<string>();
  const doc = container.ownerDocument;
  const selected = selectedUrls(container);
  for (const { slot, kind, values } of plan.expect)
    if (
      kind === 'image' &&
      values &&
      selected.has(absoluteUrl(values[0]!, doc))
    )
      shown.add(slot);
  return shown;
}

/** Image failures seen while a cell rendered, as absolute URLs. */
interface ImageEvidence {
  /** URLs the browser selected (currentSrc) and failed to load. */
  failed: Set<string>;
  /** `src` URLs passed over for another selected source (srcset, <picture>). */
  diverted: Set<string>;
}

/** `url` resolved against the document, as currentSrc reports it. */
export function absoluteUrl(url: string, doc: Document): string {
  try {
    return new URL(url, doc.baseURI).href;
  } catch {
    return url;
  }
}

/** The absolute URLs the <img> elements in the container selected. */
function selectedUrls(container: HTMLElement): Set<string> {
  const doc = container.ownerDocument;
  return new Set(
    Array.from(container.querySelectorAll('img'))
      .filter((img) => img.currentSrc)
      .map((img) => absoluteUrl(img.currentSrc, doc)),
  );
}

function findingKey(
  kind: string,
  rule: string | undefined,
  selector: string,
  fingerprint?: string,
): string {
  return `${kind}|${rule ?? ''}|${selector}|${fingerprint ?? ''}`;
}

/**
 * Checks that every slot's value reached the screen: as rendered text, in a
 * user-facing attribute (`title`, `aria-label`, `alt`, `placeholder`) of a
 * rendered element, or as a form value. Hidden elements do not count. Text
 * cut short in JavaScript ("Maximiliana Wolf…") with no full text anywhere
 * is a `truncated` finding. For the base cell it also fills `into`, which the
 * case's other cells are compared with.
 */
function reach(
  plan: CellPlan,
  container: HTMLElement,
  seen: ImageEvidence,
  unreached: string[],
  into: { base: CellRun['base']; shownRows: Set<string>; inAlt: InAlt },
): Detected[] {
  const { base, shownRows, inAlt } = into;
  const found: Detected[] = [];
  const evidence = visibleEvidence(container);
  // "Maximiliana …" and "Maximiliana…" are the same cut.
  const tidy = (text: string) => text.replace(/\s+(…|\.\.\.)/g, '$1');
  const shown = [tidy(evidence.text), tidy(evidence.spaced)];
  const appears = (value: string, attributes = evidence.attributes) => {
    const v = normalize(value);
    return (
      shown.some((text) => text.includes(v)) ||
      attributes.some((a) => a.includes(v))
    );
  };
  if (plan.condition === 'base') {
    const { attributes } = visibleEvidence(
      container,
      slotImages(plan, container),
    );
    for (const { slot, kind, values } of plan.expect)
      if (
        kind === 'text' &&
        values?.length &&
        appears(values[0]!) &&
        !appears(values[0]!, attributes)
      )
        inAlt.slots.add(slot);
    if (inAlt.slots.size) {
      inAlt.texts = [...evidence.pieces, ...generatedTexts(container)];
      inAlt.attributes = attributes;
    }
  }

  for (const { slot, kind, values, spare } of plan.expect) {
    if (values === null) continue;
    if (kind === 'image') {
      // Compare absolute URLs: currentSrc is absolute, a slot may be relative.
      const doc = container.ownerDocument;
      const src = absoluteUrl(values[0]!, doc);
      const images = Array.from(container.querySelectorAll('img'));
      if (seen.failed.has(src)) continue; // the browser tried it and it failed
      if (selectedUrls(container).has(src)) continue;
      if (
        seen.diverted.has(src) ||
        images.some((img) => {
          const attr = img.getAttribute('src');
          return attr !== null && absoluteUrl(attr, doc) === src;
        })
      ) {
        unreached.push(
          `image slot "${slot}" is in src, but the browser picked another source (srcset or <picture>), so the image was never tried`,
        );
        continue;
      }
      // A component that loads images off the DOM (Radix's Avatar) never
      // puts a failed URL on screen. If the base cell showed this slot's
      // image as an <img>, the prop is wired, and its absence now means the
      // component swapped the image for something else.
      if (plan.condition !== 'base' && base?.images.has(slot)) continue;
      const background = Array.from(
        container.querySelectorAll<HTMLElement>('[style]'),
      ).some(
        (el) =>
          el.style.backgroundImage.includes(values[0]!) ||
          el.style.backgroundImage.includes(src),
      );
      if (background && plan.condition === 'base') continue;
      unreached.push(
        background
          ? `image slot "${slot}" is a CSS background, whose failure cannot be seen`
          : `image slot "${slot}" never rendered its URL`,
      );
      continue;
    }
    if (kind === 'data') {
      // With every field of the rows null there is nothing to look for. If the
      // base cell showed this slot's rows, the component does read them. That
      // excuses no value that is still in the rows, and that base did show.
      const wanted = values.length ? values : (spare ?? []);
      if (wanted.some((value) => appears(value))) shownRows.add(slot);
      else if (values.length || (wanted.length && base?.rows.has(slot)))
        unreached.push(
          `data slot "${slot}": none of its rows' text reached the screen`,
        );
      else if (!base?.rows.has(slot))
        unreached.push(
          `data slot "${slot}": its rows hold no text or numbers to look for${wanted.length ? ' (a date or a keep field may be shown in another form)' : ''}, so whether they rendered cannot be checked`,
        );
      continue;
    }
    const value = values[0]!;
    if (appears(value)) continue;
    const cut = shown
      .map((text) => cutInScript(value, text))
      .find((c) => c !== undefined);
    if (cut) {
      const element = findTextElement(evidence.elements, cut) ?? container;
      if (allows(container, element, 'truncated')) continue;
      found.push({
        kind: 'truncated',
        element,
        detail: `“${snippet(value)}” was cut to ${Array.from(cut).length} characters in JavaScript, and no title or aria-label has the full text`,
      });
      continue;
    }
    if (
      plan.condition === 'img-404' &&
      base?.inAlt.slots.has(slot) &&
      evidence.drawn &&
      // Apart: a title that is now only an icon's label is no longer to be seen.
      containsAll(
        [...evidence.pieces, ...generatedTexts(container)],
        base.inAlt.texts,
      ) &&
      containsAll(evidence.attributes, base.inAlt.attributes)
    )
      continue; // it went with the image, and nothing else did
    unreached.push(`text slot "${slot}" never showed its value`);
  }
  return found;
}

/** The <img> elements that show an image slot, loaded or not. */
function slotImages(plan: CellPlan, container: HTMLElement): Set<Element> {
  const doc = container.ownerDocument;
  const urls = new Set(
    plan.expect.flatMap(({ kind, values }) =>
      kind === 'image' && values ? [absoluteUrl(values[0]!, doc)] : [],
    ),
  );
  return new Set(
    Array.from(container.querySelectorAll('img')).filter((img) =>
      [img.currentSrc, img.getAttribute('src')].some(
        (url) => url && urls.has(absoluteUrl(url, doc)),
      ),
    ),
  );
}

/** Whether every item of `wanted` is in `items`, as often as it is wanted. */
function containsAll(items: string[], wanted: string[]): boolean {
  const left = [...items];
  return wanted.every((item) => {
    const at = left.indexOf(item);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
}

/** The prefix of `value` (8+ characters) that is on screen followed by an ellipsis, if any. */
function cutInScript(value: string, shown: string): string | undefined {
  const v = normalize(value);
  const chars = Array.from(v);
  for (let n = chars.length - 1; n >= 8; n--) {
    const prefix = chars.slice(0, n).join('').trimEnd();
    if (shown.includes(`${prefix}…`) || shown.includes(`${prefix}...`))
      return prefix;
  }
  return undefined;
}

function findTextElement(
  elements: Element[],
  text: string,
): Element | undefined {
  let best: Element | undefined;
  for (const el of elements)
    if (
      normalize(el.textContent ?? '')
        .replace(/\s+(…|\.\.\.)/g, '$1')
        .includes(text)
    )
      best = el;
  return best;
}

async function runAxe(
  options: GalleryOptions,
  container: HTMLElement,
): Promise<Detected[]> {
  const result = await options.axe!.run(container, {
    resultTypes: ['violations'],
    elementRef: true,
    runOnly: {
      type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
    },
    ...options.axeOptions,
  });
  const out: Detected[] = [];
  for (const violation of result.violations) {
    for (const node of violation.nodes) {
      const element =
        node.element && container.contains(node.element)
          ? node.element
          : container;
      out.push({
        kind: 'axe',
        element,
        rule: violation.id,
        detail: `${violation.id}: ${violation.help}`,
      });
    }
  }
  return out;
}

export function buildReport(
  seed: string,
  cases: readonly GalleryCase[],
  conditions: ConditionId[],
  cells: GalleryCell[],
  problems: string[],
): GalleryReport {
  const findings = cells.flatMap((cell) =>
    cell.findings.filter((f) => !f.inBase),
  );
  const count = (status: GalleryCell['status']) =>
    cells.filter((cell) => cell.status === status).length;
  const unreached = cells.filter((cell) => cell.unreached.length > 0).length;
  return {
    ok: problems.length === 0 && findings.length === 0 && unreached === 0,
    seed,
    conditions,
    cases: cases.map((c) => ({ id: c.id, name: c.name })),
    cells,
    findings,
    problems,
    summary: {
      cases: cases.length,
      cells: cells.length,
      clean: count('clean'),
      broken: count('broken'),
      unreached,
      notApplicable: count('n/a'),
      findings: findings.length,
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** Joins console arguments, filling `%s`-style placeholders as the console does. */
export function formatConsole(args: unknown[]): string {
  const [first, ...rest] = args;
  if (typeof first !== 'string') return args.map(formatArg).join(' ');
  const text = first.replace(/%[sdifoOc]/g, (token) =>
    rest.length
      ? token === '%c'
        ? (rest.shift(), '')
        : formatArg(rest.shift())
      : token,
  );
  return [text, ...rest.map(formatArg)].join(' ');
}

function formatArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return arg.message;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}
