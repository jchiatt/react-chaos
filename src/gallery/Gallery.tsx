import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { CONDITIONS, planCell } from './conditions';
import { sticksOut } from './detect';
import { formatGallery } from './format';
import {
  GALLERY_CASE_KEY,
  GALLERY_CONDITION_KEY,
  GALLERY_SEED_KEY,
  readGalleryReplayFromLocation,
} from './location';
import {
  baseInfoOf,
  DEFAULT_SEED,
  mountCell,
  resolveConditions,
  sweep,
  type BaseInfo,
  type CellRun,
  type MountedCell,
} from './run';
import { GALLERY_CSS } from './styles';
import type {
  AxeLike,
  ConditionId,
  GalleryCase,
  GalleryCell,
  GalleryFinding,
  GalleryOptions,
  GalleryReport,
} from './types';

export interface GalleryProps extends Omit<
  GalleryOptions,
  'container' | 'signal' | 'onCell' | 'seed'
> {
  cases: readonly GalleryCase[];
  /** Default: the replay link's seed, or `'react-chaos'`. */
  seed?: string | undefined;
  /** Shown above the grid. */
  title?: ReactNode;
  /** Called once every cell has been checked. */
  onReport?: ((report: GalleryReport) => void) | undefined;
  /** Read and write replay links in the URL. Default true. */
  replayLinks?: boolean | undefined;
  /** Change it to run the gallery again (the cases, seed and conditions already do). */
  runKey?: string | number | undefined;
}

interface Focus {
  case: string;
  condition: ConditionId;
  finding?: number | undefined;
}

/** One cell at a time across every gallery on the page: axe cannot run twice at once. */
let lock: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = lock.then(task, task);
  lock = next.catch(() => undefined);
  return next;
}

/**
 * Unmounts a measured cell in its turn. React refuses to unmount a root from
 * an effect's cleanup and logs an error; waiting in line also means the next
 * cell is not mounted until this one is off the page.
 */
function retire(cell: MountedCell): void {
  void exclusive(async () => cell.unmount());
}

/**
 * Whether the gallery is on the page. A <Suspense> around it can take it away
 * for a while: React hides it and empties its refs, this one too, but runs no
 * cleanup of its effects.
 */
class Presence {
  here = false;
  /** How often it went. */
  left = 0;
  private waiting: (() => void)[] = [];

  ref = (el: HTMLElement | null): void => {
    this.here = el !== null;
    if (el) this.waiting.splice(0).forEach((go) => go());
    else this.left++;
  };

  back(): Promise<void> {
    return new Promise((resolve) => {
      if (this.here) resolve();
      else this.waiting.push(resolve);
    });
  }
}

/**
 * A cell of the grid is a button, and to axe's `target-size` a button around
 * or beside the component is one more target that its links and buttons are too
 * close to. With hundreds of links, working that out takes axe most of a
 * minute and gigabytes of memory. So axe is not told. Only axe: on the page the
 * cells stay buttons, or a screen reader would miss them while the grid runs.
 */
function alone(axe: AxeLike, grid: HTMLElement | null): AxeLike {
  return {
    async run(context, options) {
      const cells = [...(grid?.querySelectorAll('.rcg-cell') ?? [])];
      for (const cell of cells)
        cell.getAttribute = (name) =>
          name === 'role'
            ? null
            : Element.prototype.getAttribute.call(cell, name);
      try {
        return await axe.run(context, options);
      } finally {
        for (const cell of cells)
          delete (cell as Partial<Element>).getAttribute;
      }
    },
  };
}

/**
 * Measures a cell in its turn and hands it to `keep`. A hidden cell has no
 * layout, so one that was hidden meanwhile is measured again once the gallery
 * is back. It waits for that out of the line: other galleries go on.
 */
async function measure(
  page: Presence,
  signal: AbortSignal,
  run: CellRun,
  slot: () => HTMLElement | undefined,
  keep: (cell: MountedCell) => void,
): Promise<GalleryCell> {
  for (;;) {
    await page.back();
    const checked = await exclusive(async () => {
      if (signal.aborted) throw signal.reason;
      if (!page.here) return undefined;
      const host = slot();
      if (!host) throw new Error('react-chaos: a gallery cell has no slot');
      const { left } = page;
      const dropped = () => signal.aborted || page.left !== left;
      const { axe } = run.options;
      const options = axe
        ? { ...run.options, axe: alone(axe, host.closest('.rcg')) }
        : run.options;
      const cell = await mountCell({ ...run, options, dropped }, host).catch(
        (error: unknown) => {
          if (!dropped()) throw error;
        },
      );
      if (cell && !dropped()) {
        keep(cell);
        return cell.cell;
      }
      cell?.unmount();
      return undefined;
    });
    if (checked) return checked;
  }
}

const key = (caseId: string, condition: string) =>
  `${caseId}\u0000${condition}`;

/**
 * The Disaster Gallery: every case under every condition, live on the page,
 * with what broke outlined in red. It runs the same checks as `runGallery`,
 * one cell at a time, and leaves each cell mounted. Click a cell to replay it
 * alone; its replay link opens it again (`?gallery-case=…`).
 */
export function Gallery({
  cases,
  seed: seedProp,
  title,
  onReport,
  replayLinks = true,
  runKey,
  ...options
}: GalleryProps): ReactElement {
  const seed = useMemo(
    () =>
      seedProp ??
      (replayLinks ? readGalleryReplayFromLocation().seed : undefined) ??
      DEFAULT_SEED,
    [seedProp, replayLinks],
  );
  const { conditions } = useMemo(
    () => resolveConditions(cases, options.conditions),
    [cases, options.conditions],
  );
  const [cells, setCells] = useState<Map<string, GalleryCell>>(new Map());
  const [report, setReport] = useState<GalleryReport>();
  const [runError, setRunError] = useState<string>();
  const [focus, setFocus] = useState<Focus | undefined>(() => {
    if (!replayLinks) return undefined;
    const replay = readGalleryReplayFromLocation();
    return replay.case && replay.condition
      ? { case: replay.case, condition: replay.condition }
      : undefined;
  });
  const [copied, setCopied] = useState(false);
  const [page] = useState(() => new Presence());
  const hosts = useRef(new Map<string, HTMLDivElement>());
  // Each grid run has an identity; the open replay belongs to one run and
  // compares against that run's measured base cells.
  const [run, setRun] = useState<{ id: number; bases: Map<string, BaseInfo> }>({
    id: 0,
    bases: new Map(),
  });
  const latest = useRef({ options, onReport, focus });
  latest.current = { options, onReport, focus };

  useEffect(() => {
    const controller = new AbortController();
    const mounted: MountedCell[] = [];
    setCells(new Map());
    setReport(undefined);
    setRunError(undefined);
    const bases = new Map<string, BaseInfo>();
    setRun((prev) => ({ id: prev.id + 1, bases }));
    const onCell = (cell: GalleryCell) => {
      if (!controller.signal.aborted)
        setCells((prev) =>
          new Map(prev).set(key(cell.case, cell.condition), cell),
        );
    };
    const opts = {
      ...latest.current.options,
      seed,
      signal: controller.signal,
      onCell,
    };
    sweep(
      cases,
      opts,
      (run) => {
        const { case: caseDef, condition } = run.plan;
        return measure(
          page,
          controller.signal,
          run,
          () => hosts.current.get(key(caseDef.id, condition)),
          (cell) => {
            mounted.push(cell);
            const measured = baseInfoOf(cell.cell);
            if (condition === 'base' && measured) {
              bases.set(caseDef.id, measured);
              setRun((prev) => ({ ...prev, bases: new Map(bases) }));
            }
          },
        );
      },
      () => latest.current.focus?.case,
    ).then(
      (result) => {
        if (controller.signal.aborted) return;
        setReport(result);
        latest.current.onReport?.(result);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setRunError(String(error));
      },
    );
    return () => {
      controller.abort(new Error('gallery re-run'));
      mounted.forEach(retire);
    };
    // `options` other than these are read at run time, so a new object each render does not re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cases, seed, conditions.join(), options.wrap, options.axe, runKey]);

  const open = useCallback(
    (next: Focus | undefined) => {
      setFocus(next);
      if (!replayLinks || typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      if (next) {
        url.searchParams.set(GALLERY_SEED_KEY, seed);
        url.searchParams.set(GALLERY_CASE_KEY, next.case);
        url.searchParams.set(GALLERY_CONDITION_KEY, next.condition);
      } else {
        url.searchParams.delete(GALLERY_CASE_KEY);
        url.searchParams.delete(GALLERY_CONDITION_KEY);
      }
      window.history.replaceState(window.history.state, '', url);
    },
    [replayLinks, seed],
  );

  const total = cases.length * conditions.length;
  const done = cells.size;
  // In the order of the grid: the base cell of an opened case is checked early.
  const checked = cases.flatMap((c) =>
    conditions.flatMap((condition) => cells.get(key(c.id, condition)) ?? []),
  );
  const findings = report
    ? report.findings
    : checked.flatMap((cell) => cell.findings.filter((f) => !f.inBase));
  const info = new Map(CONDITIONS.map((c) => [c.id, c]));

  return (
    <div
      ref={page.ref}
      className={`rcg${report || runError ? '' : ' is-running'}`}
    >
      <style>{GALLERY_CSS}</style>
      <header className="rcg-head">
        <div>
          <div className="rcg-title">{title ?? 'Disaster gallery'}</div>
          <div className="rcg-meta">
            seed <code>{seed}</code> · {cases.length} cases ×{' '}
            {conditions.length} conditions
            {report ? (
              <>
                {' · '}
                {report.summary.broken} broken, {report.summary.clean} clean
                {report.summary.unreached
                  ? `, ${report.summary.unreached} unreached`
                  : ''}
                {report.summary.notApplicable
                  ? `, ${report.summary.notApplicable} n/a`
                  : ''}
              </>
            ) : (
              <>
                {' '}
                · checking {Math.min(done + 1, total)} of {total}…
              </>
            )}
          </div>
        </div>
        <div className="rcg-actions">
          <span
            className={`rcg-verdict ${report ? (report.ok ? 'is-ok' : 'is-bad') : 'is-running'}`}
          >
            {report
              ? report.ok
                ? 'Nothing broke'
                : `${report.summary.findings} finding${report.summary.findings === 1 ? '' : 's'}`
              : `${findings.length} so far`}
          </span>
          {report && (
            <button
              type="button"
              className="rcg-button"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(formatGallery(report))
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  });
              }}
            >
              {copied ? 'Copied' : 'Copy as text'}
            </button>
          )}
        </div>
      </header>
      {!report && (
        <div className="rcg-progress">
          <span style={{ width: `${(done / Math.max(total, 1)) * 100}%` }} />
        </div>
      )}
      {runError && (
        <div className="rcg-problem">The gallery stopped: {runError}</div>
      )}
      {report?.problems.map((problem) => (
        <div key={problem} className="rcg-problem">
          {problem}
        </div>
      ))}

      {focus && (
        <FocusPanel
          key={`${key(focus.case, focus.condition)}\u0000${run.id}`}
          page={page}
          base={run.bases.get(focus.case)}
          focus={focus}
          seed={seed}
          cases={cases}
          options={options}
          onClose={() => open(undefined)}
          onHighlight={(finding) => setFocus({ ...focus, finding })}
        />
      )}

      <div className="rcg-scroll">
        {cases.map((c) => {
          const own = findings.filter((f) => f.case === c.id).length;
          return (
            <section key={c.id} className="rcg-row" aria-label={c.name}>
              <div className="rcg-case">
                <div className="rcg-case-name">{c.name}</div>
                <div className={`rcg-case-count${own ? ' is-bad' : ''}`}>
                  {own ? `${own} finding${own === 1 ? '' : 's'}` : ''}
                </div>
              </div>
              {conditions.map((condition) => {
                const plan = planCell(c, condition, seed);
                const cell = cells.get(key(c.id, condition));
                const status =
                  cell?.status ?? (plan.applies ? 'pending' : 'n/a');
                const focused =
                  focus?.case === c.id && focus.condition === condition;
                const about = info.get(condition);
                return (
                  <div
                    key={condition}
                    className={`rcg-cell is-${status.replace('/', '')}${focused ? ' is-focused' : ''}`}
                    role={plan.applies ? 'button' : undefined}
                    tabIndex={plan.applies ? 0 : undefined}
                    aria-label={`${c.name} under ${about?.label ?? condition}: ${status}`}
                    title={
                      plan.applies
                        ? `${about?.description ?? ''} Click to replay this cell alone.`
                        : `${about?.label ?? condition} changes nothing for ${c.name}.`
                    }
                    onClick={() =>
                      plan.applies && open({ case: c.id, condition })
                    }
                    onKeyDown={(event) => {
                      if (
                        plan.applies &&
                        (event.key === 'Enter' || event.key === ' ')
                      ) {
                        event.preventDefault();
                        open({ case: c.id, condition });
                      }
                    }}
                  >
                    <div className="rcg-cell-label">
                      {about?.label ?? condition}
                    </div>
                    {plan.applies ? (
                      <div className="rcg-stage" style={{ width: plan.width }}>
                        <div
                          className="rcg-host"
                          ref={(el) => {
                            const k = key(c.id, condition);
                            if (el) hosts.current.set(k, el);
                            else hosts.current.delete(k);
                          }}
                        />
                        {cell && <Overlays cell={cell} />}
                      </div>
                    ) : (
                      <div className="rcg-na">n/a</div>
                    )}
                    <CellBadge cell={cell} applies={plan.applies} />
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>

      <FindingList
        findings={findings}
        cases={cases}
        unreached={checked.filter((cell) => cell.unreached.length)}
        onOpen={open}
      />
    </div>
  );
}

function CellBadge({
  cell,
  applies,
}: {
  cell: GalleryCell | undefined;
  applies: boolean;
}) {
  if (!applies) return null;
  if (!cell) return <span className="rcg-badge is-pending">…</span>;
  const own = cell.findings.filter((f) => !f.inBase).length;
  const inherited = cell.findings.length - own;
  if (cell.status === 'broken')
    return (
      <span
        className="rcg-badge is-bad"
        title={inherited ? `${inherited} also in base` : undefined}
      >
        {own ? `✗ ${own}` : `✗ ${inherited} as in base`}
      </span>
    );
  if (cell.status === 'unreached')
    return (
      <span
        className="rcg-badge is-unreached"
        title={cell.unreached.join('\n')}
      >
        ? unreached
      </span>
    );
  return <span className="rcg-badge is-ok">✓</span>;
}

function label(finding: GalleryFinding): string {
  switch (finding.kind) {
    case 'axe':
      return `axe: ${finding.rule}`;
    case 'escapes-container':
      return 'escapes';
    case 'broken-image':
      return 'broken image';
    case 'console-error':
      return 'console.error';
    default:
      return finding.kind;
  }
}

function Detail({ finding }: { finding: GalleryFinding }) {
  return (
    <>
      <span className="rcg-detail">
        <code>{finding.selector}</code> {finding.detail}
      </span>
      {finding.rows && <span className="rcg-rows">{finding.rows}</span>}
    </>
  );
}

function Overlays({
  cell,
  highlight,
}: {
  cell: GalleryCell;
  highlight?: number | undefined;
}) {
  return (
    <div className="rcg-overlays" aria-hidden="true">
      {cell.findings.map((finding, i) => (
        <div
          key={i}
          className={`rcg-box${finding.inBase ? ' is-base' : ''}${highlight === i ? ' is-highlight' : ''}`}
          style={{
            left: finding.rect.x - 2,
            top: finding.rect.y - 2,
            width: finding.rect.width + 4,
            height: finding.rect.height + 4,
          }}
          title={`${finding.kind}: ${finding.detail}`}
        >
          <span className="rcg-chip">{label(finding)}</span>
        </div>
      ))}
    </div>
  );
}

function FindingList({
  findings,
  cases,
  unreached,
  onOpen,
}: {
  findings: GalleryFinding[];
  cases: readonly GalleryCase[];
  unreached: GalleryCell[];
  onOpen: (focus: Focus) => void;
}) {
  if (!findings.length && !unreached.length) return null;
  const names = new Map(cases.map((c) => [c.id, c.name]));
  // By its place in its cell: new findings also come in above the one that
  // somebody has the focus on.
  const keyOf = ({ case: id, condition }: GalleryFinding, i: number) => {
    const first = findings.findIndex(
      (f) => f.case === id && f.condition === condition,
    );
    return `${key(id, condition)}\u0000${i - first}`;
  };
  return (
    <section className="rcg-list">
      <h3>What broke</h3>
      <ol>
        {findings.map((finding, i) => (
          <li key={keyOf(finding, i)}>
            <button
              type="button"
              onClick={() =>
                onOpen({ case: finding.case, condition: finding.condition })
              }
            >
              <span className={`rcg-kind is-${finding.kind}`}>
                {label(finding)}
              </span>
              <strong>{names.get(finding.case) ?? finding.case}</strong>
              <span className="rcg-under"> × {finding.condition}</span>
              <Detail finding={finding} />
            </button>
          </li>
        ))}
        {unreached.flatMap((cell) =>
          cell.unreached.map((reason) => (
            <li key={`${cell.case}/${cell.condition}/${reason}`}>
              <button
                type="button"
                onClick={() =>
                  onOpen({ case: cell.case, condition: cell.condition })
                }
              >
                <span className="rcg-kind is-unreached">unreached</span>
                <strong>{names.get(cell.case) ?? cell.case}</strong>
                <span className="rcg-under"> × {cell.condition}</span>
                <span className="rcg-detail">
                  {reason}. Not counted as a pass.
                </span>
              </button>
            </li>
          )),
        )}
      </ol>
    </section>
  );
}

const STAGE_PADDING = 28;
const NO_ROOM = { left: 0, top: 0, right: 0, bottom: 0 };

function FocusPanel({
  page,
  focus,
  base,
  seed,
  cases,
  options,
  onClose,
  onHighlight,
}: {
  page: Presence;
  focus: Focus;
  /** The grid run's measurements of this case's base cell, once taken. */
  base: BaseInfo | undefined;
  seed: string;
  cases: readonly GalleryCase[];
  options: Omit<GalleryOptions, 'seed'>;
  onClose: () => void;
  onHighlight: (finding: number | undefined) => void;
}) {
  const caseDef = cases.find((c) => c.id === focus.case);
  const host = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState<GalleryCell>();
  /** Room around the checked cell for what sticks out of it. */
  const [room, setRoom] = useState<typeof NO_ROOM>();
  /** The same, with what has opened since. */
  const [opened, setOpened] = useState<typeof NO_ROOM>();
  /** Whether the panel is too narrow for that. */
  const [scrolls, setScrolls] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();
  const [replays, setReplays] = useState(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, []);

  // Replays compare against the grid's own base cell, measured in place
  // with the same inherited styles, so the verdict matches the grid's.
  const needsBase = focus.condition !== 'base';
  const ready = !needsBase || base !== undefined;
  useEffect(() => {
    if (!caseDef || !host.current || !ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    let mounted: MountedCell | undefined;
    setCell(undefined);
    setRoom(undefined);
    setError(undefined);
    const target = host.current;
    measure(
      page,
      signal,
      {
        plan: planCell(caseDef, focus.condition, seed),
        seed,
        options: { ...optionsRef.current, seed },
        base: needsBase ? base : undefined,
      },
      () => target,
      (cell) => {
        mounted = cell;
        setRoom(sticksOut(target));
        setCell(cell.cell);
      },
    ).catch((e: unknown) => !signal.aborted && setError(String(e)));
    return () => {
      controller.abort();
      if (mounted) retire(mounted);
    };
  }, [page, caseDef, focus.condition, seed, replays, ready, base, needsBase]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The cell scrolls only where the panel is too narrow for it, and only once
  // it is checked: nothing around it may clip it while it is measured.
  const checked = room !== undefined;
  useEffect(() => {
    const body = stage.current?.parentElement?.parentElement;
    if (!checked || !body || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      // To leave the page is a resize too, and the ref is empty by then. The
      // cleanup below comes later, or not at all while a <Suspense> waits.
      if (stage.current)
        setScrolls(stage.current.offsetWidth > body.clientWidth);
    });
    observer.observe(body);
    observer.observe(stage.current!);
    return () => {
      observer.disconnect();
      setScrolls(false);
    };
  }, [checked]);

  // A box that scrolls cuts off what opens beside the cell later, such as a
  // tooltip. So while that is open, the box reaches further out.
  useEffect(() => {
    const cell = host.current;
    if (!scrolls || !cell) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        setOpened(sticksOut(cell));
      }, 50);
    };
    const observer = new MutationObserver(look);
    observer.observe(cell, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    // What CSS opens changes nothing in the DOM.
    const events =
      'pointerover pointerout focusin focusout transitionend animationend';
    for (const type of events.split(' ')) cell.addEventListener(type, look);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      for (const type of events.split(' '))
        cell.removeEventListener(type, look);
      setOpened(undefined);
    };
  }, [scrolls]);
  const out = (side: keyof typeof NO_ROOM) =>
    Math.max((room ?? NO_ROOM)[side], (opened ?? NO_ROOM)[side]);
  // Above and to the left it does so without moving the cell: that would take
  // the button away from under the pointer, and close its tooltip.
  const up = out('top') - (room ?? NO_ROOM).top;
  const aside = out('left') - (room ?? NO_ROOM).left;

  const condition = CONDITIONS.find((c) => c.id === focus.condition);
  const link =
    typeof window === 'undefined'
      ? ''
      : (() => {
          const url = new URL(window.location.href);
          url.searchParams.set(GALLERY_SEED_KEY, seed);
          url.searchParams.set(GALLERY_CASE_KEY, focus.case);
          url.searchParams.set(GALLERY_CONDITION_KEY, focus.condition);
          return url.toString();
        })();

  return (
    <section
      ref={panel}
      className="rcg-focus"
      aria-label={`${caseDef?.name ?? focus.case} under ${focus.condition}, replayed alone`}
    >
      <div className="rcg-focus-head">
        <div>
          <div className="rcg-title">
            {caseDef?.name ?? focus.case}{' '}
            <span className="rcg-under">
              × {condition?.label ?? focus.condition}
            </span>
          </div>
          <div className="rcg-meta">{condition?.description}</div>
        </div>
        <div className="rcg-actions">
          <button
            type="button"
            className="rcg-button"
            onClick={() => setReplays((n) => n + 1)}
          >
            Replay
          </button>
          <button
            type="button"
            className="rcg-button"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>
      </div>
      {!caseDef && (
        <div className="rcg-problem">
          No case "{focus.case}" in this gallery.
        </div>
      )}
      {error && <div className="rcg-problem">{error}</div>}
      <div className="rcg-focus-body">
        <div
          className={`rcg-focus-stage-wrap${scrolls ? ' is-scrolling' : ''}`}
          style={
            up || aside
              ? {
                  margin: `${-up}px 0 0 ${-aside}px`,
                  maxWidth: `calc(100% + ${aside}px)`,
                  backgroundPosition: `${aside}px ${up}px`,
                  pointerEvents: 'none', // what it reaches over can be pressed
                }
              : undefined
          }
        >
          <div
            className="rcg-focus-room"
            ref={stage}
            style={{
              paddingTop: STAGE_PADDING + out('top'),
              paddingRight: STAGE_PADDING + out('right'),
              paddingBottom: STAGE_PADDING + out('bottom'),
              paddingLeft: STAGE_PADDING + out('left'),
            }}
          >
            <div
              className="rcg-stage"
              style={{ width: cell?.width ?? caseDef?.width }}
            >
              <div className="rcg-host" ref={host} />
              {cell && <Overlays cell={cell} highlight={focus.finding} />}
            </div>
          </div>
        </div>
        <div className="rcg-focus-side">
          {!cell && !error && (
            <div className="rcg-meta">
              {ready
                ? 'Rendering…'
                : 'Waiting for the grid to check the base cell…'}
            </div>
          )}
          {cell && (
            <>
              <div
                className={`rcg-verdict ${cell.status === 'clean' ? 'is-ok' : cell.status === 'broken' ? 'is-bad' : 'is-running'}`}
              >
                {cell.status === 'clean'
                  ? 'Nothing broke'
                  : cell.status === 'broken'
                    ? `${cell.findings.length} finding${cell.findings.length === 1 ? '' : 's'}`
                    : 'Unreached: proves nothing'}
              </div>
              <ul className="rcg-focus-findings">
                {cell.findings.map((finding, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={focus.finding === i ? 'is-active' : undefined}
                      onClick={() =>
                        onHighlight(focus.finding === i ? undefined : i)
                      }
                    >
                      <span className={`rcg-kind is-${finding.kind}`}>
                        {label(finding)}
                      </span>
                      {finding.inBase && (
                        <span className="rcg-under"> (also in base)</span>
                      )}
                      <Detail finding={finding} />
                    </button>
                  </li>
                ))}
                {cell.unreached.map((reason) => (
                  <li key={reason} className="rcg-detail">
                    <span className="rcg-kind is-unreached">unreached</span>{' '}
                    {reason}
                  </li>
                ))}
              </ul>
              {Object.keys(cell.values).length > 0 && (
                <dl className="rcg-values">
                  {Object.entries(cell.values).map(([slot, value]) => (
                    <div key={slot}>
                      <dt>{slot}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {cell.error && <pre className="rcg-error">{cell.error}</pre>}
              {cell.hint && <p className="rcg-meta">Hint: {cell.hint}</p>}
              <div className="rcg-replay">
                Replay link <code>{cell.replay}</code>
                {link && (
                  <button
                    type="button"
                    className="rcg-button"
                    onClick={() => void navigator.clipboard?.writeText(link)}
                  >
                    Copy link
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
