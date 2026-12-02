import { useEffect, useRef, useState } from 'react';
import {
  formatBlastRadius,
  type BlastRadiusReport,
  type BlastRadiusRow,
  type BlastRadiusViolation,
} from 'react-chaos/experiment';
import type { Layout } from './Store';
import { plantedBugs, replayHint, sweepStore } from './sweep';

interface Chaos {
  faults?: string[] | undefined;
  seed?: string | undefined;
}

/** Builds a link to this page with the given layout and chaos settings. */
function href(layout: Layout, chaos: Chaos = {}) {
  const params = new URLSearchParams();
  if (layout === 'fixed') params.set('layout', 'fixed');
  for (const fault of chaos.faults ?? []) params.append('chaos-fault', fault);
  if (chaos.seed !== undefined) params.set('chaos', chaos.seed);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ''}`;
}

// The last report per layout and whether the lab was left open survive the
// page loads that replaying a fault or switching layouts cause.
const reportKey = (layout: Layout) => `kiln-chaos-lab:report:${layout}`;
const OPEN_KEY = 'kiln-chaos-lab:open';

function load<T>(key: string, valid: (value: unknown) => boolean): T | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    return valid(value) ? (value as T) : null;
  } catch {
    return null; // storage can be blocked, e.g. in some private modes
  }
}

function save(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing to keep then; the lab still works for this page.
  }
}

const isReport = (value: unknown) =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as BlastRadiusReport).rows) &&
  // A report saved by an older version of the lab lacks `escaped`.
  typeof (value as BlastRadiusReport).summary?.escaped === 'number';

/** The report's own summary, the same words `formatBlastRadius` prints. */
function summarize({ summary }: BlastRadiusReport) {
  return `${summary.contained} of ${summary.faults} faults contained, ${summary.violated} violated, ${summary.escaped} escaped, ${summary.unreached} unreached.`;
}

function tone(report: BlastRadiusReport) {
  if (report.ok) return 'ok';
  return failed(report) ? 'bad' : 'warn';
}

/** Faults that broke something, as opposed to proving nothing. */
const failed = ({ summary }: BlastRadiusReport) =>
  summary.violated + summary.escaped > 0;

const OUTCOME_MARK: Record<BlastRadiusRow['outcome'], string> = {
  contained: '✓',
  violated: '✗',
  escaped: '✗',
  unreached: '?',
};

/**
 * Brings the first fallback on the page into view and marks it, so a replay
 * shows the failure it replays. The fallback may need a frame or two to
 * appear, so this looks for it briefly.
 */
function revealFirstFallback() {
  let frames = 0;
  let handle = 0;
  const look = () => {
    const fallback = document.querySelector<HTMLElement>(
      '.store [role="alert"]',
    );
    if (!fallback) {
      if (++frames < 30) handle = requestAnimationFrame(look);
      return;
    }
    fallback.classList.add('replay-target');
    const top =
      fallback.getBoundingClientRect().top +
      window.scrollY -
      window.innerHeight * 0.2;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: still ? 'auto' : 'smooth',
    });
  };
  handle = requestAnimationFrame(look);
  return () => cancelAnimationFrame(handle);
}

export function ChaosLab({
  layout,
  seed,
  faults,
}: {
  layout: Layout;
  seed: string | undefined;
  faults: string[] | undefined;
}) {
  const chaosOn = seed !== undefined || faults !== undefined;
  const [saved] = useState(() =>
    load<BlastRadiusReport>(reportKey(layout), isReport),
  );
  // With chaos on, the store is the point: the lab starts collapsed.
  const [open, setOpen] = useState(
    () => !chaosOn && load<boolean>(OPEN_KEY, (v) => v === false) === null,
  );
  const [rows, setRows] = useState<BlastRadiusRow[]>(saved?.rows ?? []);
  const [report, setReport] = useState<BlastRadiusReport | null>(saved);
  const [running, setRunning] = useState(false);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [seedDraft, setSeedDraft] = useState(seed ?? '');

  // Focus follows the panel when someone opens or closes it, but not on load.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  function toggle(next: boolean) {
    moveFocus.current = true;
    setOpen(next);
    save(OPEN_KEY, next);
  }
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (open ? headingRef : toggleRef).current?.focus({ preventScroll: true });
    // Docking reflows the store; keep the replayed failure in view.
    requestAnimationFrame(() =>
      document
        .querySelector('.replay-target')
        ?.scrollIntoView({ block: 'center' }),
    );
  }, [open]);

  // On wide screens the store moves over to make room for the open lab, and
  // the collapsed replay card gets room below the store.
  useEffect(() => {
    document.body.classList.toggle('lab-open', open);
    document.body.classList.toggle('lab-collapsed', !open && chaosOn);
  }, [open, chaosOn]);

  useEffect(() => (chaosOn ? revealFirstFallback() : undefined), [chaosOn]);

  useEffect(() => {
    if (copy !== 'copied') return;
    const timer = setTimeout(() => setCopy('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copy]);

  async function run() {
    // aria-disabled rather than disabled, so focus stays on the button.
    if (running) return;
    setRunning(true);
    setRows([]);
    setReport(null);
    setCopy('idle');
    // The sweep mounts the store again and again into this hidden container,
    // in this real browser, while the page you see stays untouched.
    const host = document.body.appendChild(document.createElement('div'));
    host.className = 'lab-sandbox';
    host.setAttribute('aria-hidden', 'true');
    host.inert = true;
    try {
      const result = await sweepStore(layout, host, {
        onRow: (row) => setRows((done) => [...done, row]),
      });
      setReport(result);
      save(reportKey(layout), result);
    } finally {
      host.remove();
      setRunning(false);
    }
  }

  async function copyText(text: string) {
    try {
      if (!navigator.clipboard) throw new Error('No clipboard');
      await navigator.clipboard.writeText(text);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }

  const mode = faults
    ? `Replaying ${faults.map((f) => `“${f}”`).join(', ')}`
    : seed !== undefined
      ? `Seeded chaos “${seed}”`
      : 'Chaos off';
  const layoutName =
    layout === 'buggy' ? 'buggy boundaries' : 'fixed boundaries';

  if (!open) {
    if (!chaosOn) {
      return (
        <button
          ref={toggleRef}
          className="lab-toggle"
          onClick={() => toggle(true)}
          aria-expanded="false"
        >
          🐒 Chaos Lab
        </button>
      );
    }
    return (
      <aside className="lab-card" aria-label="Chaos Lab">
        <div className="lab-card-head">
          <p className="lab-card-title">
            <span aria-hidden="true">🐒 </span>
            {mode}
            <span className="lab-card-layout muted">{layoutName}</span>
          </p>
          <button
            ref={toggleRef}
            className="button small"
            onClick={() => toggle(true)}
            aria-expanded="false"
          >
            Open lab
          </button>
        </div>
        <ChaosNote
          layout={layout}
          seed={seed}
          faults={faults}
          report={report}
        />
      </aside>
    );
  }

  const regions = report
    ? report.regions.map((region) => region.id)
    : Object.keys(rows[0]?.regions ?? {});
  const requires = new Map(
    report?.regions.map((region) => [region.id, region.requires]) ?? [],
  );
  const status = running
    ? 'Sweeping the store, one fault at a time…'
    : report
      ? `Blast radius: ${summarize(report)}`
      : '';

  return (
    <section
      className="lab"
      aria-labelledby="lab-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') toggle(false);
      }}
    >
      <header className="lab-header">
        <div>
          <h2 id="lab-title" ref={headingRef} tabIndex={-1}>
            <span aria-hidden="true">🐒 </span>Chaos Lab
          </h2>
          <p className="lab-mode">
            {mode} · {layoutName}
          </p>
        </div>
        <button
          className="lab-close"
          onClick={() => toggle(false)}
          aria-label="Close the Chaos Lab"
          aria-expanded="true"
        >
          ×
        </button>
      </header>

      {chaosOn ? (
        <ChaosNote
          layout={layout}
          seed={seed}
          faults={faults}
          report={report}
          inLab
        />
      ) : (
        <p className="lab-intro">
          Two error-boundary bugs are planted in this shop. Run the sweep: it
          breaks each part in turn, in a hidden copy of the store, and maps what
          fell with it.
        </p>
      )}

      <div className="lab-controls">
        <div className="segmented" role="group" aria-label="Boundaries">
          {(['buggy', 'fixed'] as const).map((option) => (
            <a
              key={option}
              // Keeps the fault or seed, so one failure compares across layouts.
              href={href(option, { faults, seed })}
              aria-current={layout === option ? 'true' : undefined}
            >
              {option === 'buggy' ? 'Buggy boundaries' : 'Fixed boundaries'}
            </a>
          ))}
        </div>
        <button
          className="button primary"
          onClick={run}
          aria-disabled={running}
        >
          {running ? 'Sweeping…' : 'Run blast radius'}
        </button>
      </div>

      <p className="sr-only" role="status">
        {status}
      </p>

      {(rows.length > 0 || running) && (
        <>
          <div className="matrix-wrap">
            <table className="matrix">
              <thead>
                <tr>
                  <th className="corner" scope="col">
                    fault ↓ region →
                  </th>
                  {regions.map((id) => (
                    <th key={id} className="region" scope="col">
                      <span>{id}</span>
                    </th>
                  ))}
                  <th className="outcome-head" scope="col">
                    outcome
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const replayed =
                    faults?.length === 1 && faults[0] === row.fault;
                  const broken = new Map(
                    row.violations.map((v) => [v.region, v]),
                  );
                  const link = href(layout, { faults: [row.fault] });
                  return (
                    <tr
                      key={row.fault}
                      className={`row-${row.outcome}`}
                      aria-current={replayed ? 'true' : undefined}
                      title={`Open the store with only “${row.fault}” failing`}
                      onClick={(event) => {
                        // The link navigates by itself; the row is a bigger target.
                        if ((event.target as Element).closest('a')) return;
                        window.location.assign(link);
                      }}
                    >
                      <th className="fault" scope="row">
                        <a href={link}>
                          <span className="mark" aria-hidden="true">
                            {OUTCOME_MARK[row.outcome]}
                          </span>
                          {row.fault}
                          <span className="sr-only">, {row.outcome}</span>
                        </a>
                      </th>
                      {regions.map((id) => (
                        <Cell
                          key={id}
                          row={row}
                          region={id}
                          violation={broken.get(id)}
                          requires={requires.get(id) ?? []}
                        />
                      ))}
                      <td className="outcome">{row.outcome}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Legend />
        </>
      )}

      {report && (
        <div className="lab-report">
          <div className={`verdict ${tone(report)}`}>
            <p>
              <span aria-hidden="true">
                {report.ok ? '✓ ' : failed(report) ? '✗ ' : '? '}
              </span>
              {summarize(report)}
            </p>
            <button
              className="button small"
              onClick={() => copyText(formatBlastRadius(report))}
            >
              {copy === 'copied' ? 'Copied' : 'Copy as text'}
            </button>
          </div>
          {copy === 'failed' && (
            <label className="copy-fallback">
              <span>The clipboard is not available here. Select and copy:</span>
              <textarea
                readOnly
                rows={6}
                value={formatBlastRadius(report)}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
          )}
          {report.problems.map((problem) => (
            <p key={problem} className="problem">
              {problem}
            </p>
          ))}
          {report.violations.length > 0 && (
            <WhatWentWrong layout={layout} violations={report.violations} />
          )}
        </div>
      )}

      <form
        className="lab-seed"
        onSubmit={(event) => {
          event.preventDefault();
          if (seedDraft.trim() === '') return;
          window.location.assign(href(layout, { seed: seedDraft }));
        }}
      >
        <label>
          <span>Random chaos with a seed</span>
          <input
            value={seedDraft}
            onChange={(event) => setSeedDraft(event.target.value)}
            placeholder="any text"
          />
        </label>
        <button
          className="button small"
          type="submit"
          disabled={seedDraft.trim() === ''}
        >
          Break things
        </button>
        <button
          className="button small"
          type="button"
          onClick={() => {
            const next = Math.random().toString(36).slice(2, 8);
            window.location.assign(href(layout, { seed: next }));
          }}
        >
          Roll
        </button>
        {chaosOn && (
          <a className="button small ghost" href={href(layout)}>
            Stop chaos
          </a>
        )}
      </form>
    </section>
  );
}

/**
 * One region under one fault. Shape says what the region did (filled: up,
 * ring: down); red and ✗ say it broke the hypothesis.
 */
function Cell({
  row,
  region,
  violation,
  requires,
}: {
  row: BlastRadiusRow;
  region: string;
  violation: BlastRadiusViolation | undefined;
  requires: string[];
}) {
  if (row.outcome === 'unreached') {
    return (
      <td title={`“${row.fault}” was not reached, so this row proves nothing.`}>
        <span className="dot dot-unreached" aria-hidden="true" />
        <span className="sr-only">{region}: not measured</span>
      </td>
    );
  }
  const state = row.regions[region] ?? 'down';
  let label: string;
  let reason: string;
  if (violation) {
    label = state === 'up' ? 'up, should be down' : 'down, should be up';
    reason = violation.message;
  } else if (state === 'up') {
    label = 'up';
    reason = `“${region}” stayed up.`;
  } else {
    label = 'down, expected';
    const cause = requires.find((id) => row.regions[id] === 'down');
    reason = cause
      ? `“${region}” went down, as expected: it requires “${cause}”, which went down.`
      : `“${region}” went down, as expected: the fault was inside it, or a region around it went down.`;
  }
  return (
    <td title={reason}>
      <span
        className={`dot dot-${state}${violation ? ' dot-bad' : ''}`}
        aria-hidden="true"
      >
        {violation ? '✗' : null}
      </span>
      <span className="sr-only">
        {region}: {label}
        {violation ? ` (${violation.kind})` : ''}
      </span>
    </td>
  );
}

function Legend() {
  return (
    <div className="legend">
      <ul>
        <li>
          <span className="dot dot-up" aria-hidden="true" /> up
        </li>
        <li title="The fault was inside the region, or a region it requires or sits inside went down.">
          <span className="dot dot-down" aria-hidden="true" /> down, expected
        </li>
        <li title="A half-alive region: something it requires went down and it stayed up.">
          <span className="dot dot-up dot-bad" aria-hidden="true">
            ✗
          </span>{' '}
          up, should be down
        </li>
        <li title="The fault spread: the region went down although the fault was outside it.">
          <span className="dot dot-down dot-bad" aria-hidden="true">
            ✗
          </span>{' '}
          down, should be up
        </li>
        <li>
          <span className="dot dot-unreached" aria-hidden="true" /> not reached
        </li>
      </ul>
      <p>Click a row to open the store with only that fault.</p>
    </div>
  );
}

/** Each planted bug with the violations it caused, then anything else found. */
function WhatWentWrong({
  layout,
  violations,
}: {
  layout: Layout;
  violations: BlastRadiusViolation[];
}) {
  const bugs = layout === 'buggy' ? plantedBugs : [];
  const causedBy = (bug: (typeof plantedBugs)[number]) =>
    violations.filter((v) =>
      bug.violations.some(
        (p) =>
          p.fault === v.fault && p.region === v.region && p.kind === v.kind,
      ),
    );
  const explained = new Set(bugs.flatMap(causedBy));
  const other = violations.filter((v) => !explained.has(v));
  return (
    <div className="bugs">
      <h3>What went wrong</h3>
      {bugs.map((bug) => {
        const found = causedBy(bug);
        if (found.length === 0) return null;
        return (
          <article key={bug.title}>
            <h4>{bug.title}</h4>
            <Violations layout={layout} violations={found} />
            <p>{bug.why}</p>
            <p>
              <strong>Fix:</strong> {bug.fix}
            </p>
          </article>
        );
      })}
      {other.length > 0 && (
        <article>
          <h4>
            {bugs.length ? 'Not one of the planted bugs' : 'Broken hypotheses'}
          </h4>
          <Violations layout={layout} violations={other} />
        </article>
      )}
      {layout === 'buggy' && (
        <a className="button primary" href={href('fixed')}>
          Switch to the fixed boundaries
        </a>
      )}
    </div>
  );
}

function Violations({
  layout,
  violations,
}: {
  layout: Layout;
  violations: BlastRadiusViolation[];
}) {
  return (
    <ul className="violations">
      {violations.map((v) => (
        <li key={`${v.fault}-${v.region}`}>
          <span className={`kind kind-${v.kind}`}>{v.kind}</span>{' '}
          <a href={href(layout, { faults: [v.fault] })}>{v.fault}</a> →{' '}
          <strong>{v.region}</strong>
          <p className="muted">{v.message}</p>
        </li>
      ))}
    </ul>
  );
}

const NOTE_OUTCOME: Record<
  Exclude<BlastRadiusRow['outcome'], 'violated'>,
  string
> = {
  contained: '✓ Contained: every region outside the fault stayed up.',
  escaped:
    '✗ Escaped every boundary: nothing caught the error, so the whole store went down.',
  unreached:
    '? This fault was not reached in the last sweep, so it proved nothing.',
};

/**
 * What the chaos now on the page does: for a replay, the fault's verdict from
 * the last sweep and where to look; for a seed, how to read the fallbacks.
 */
function ChaosNote({
  layout,
  seed,
  faults,
  report,
  inLab = false,
}: {
  layout: Layout;
  seed: string | undefined;
  faults: string[] | undefined;
  report: BlastRadiusReport | null;
  /** The open lab has its own Stop chaos and Run buttons. */
  inLab?: boolean;
}) {
  if (!faults) {
    if (seed === undefined) return null;
    return (
      <div className="chaos-note">
        <p>
          Each chaos site fails with a chance of 30%, decided by the seed, so
          this page breaks the same way every time. Every fallback names its
          site.
        </p>
        {!inLab && (
          <p className="chaos-note-links">
            <a href={href(layout)}>Stop chaos</a>
          </p>
        )}
      </div>
    );
  }
  const other: Layout = layout === 'buggy' ? 'fixed' : 'buggy';
  return (
    <div className="chaos-note">
      {faults.map((fault) => {
        const row = report?.rows.find((r) => r.fault === fault);
        const planted =
          layout === 'buggy'
            ? plantedBugs.flatMap((bug) =>
                bug.violations.filter((v) => v.fault === fault),
              )
            : [];
        const hint = replayHint(layout, fault);
        return (
          <div key={fault}>
            {row ? (
              <>
                {row.outcome !== 'violated' && (
                  <p className={`note-outcome note-${row.outcome}`}>
                    {NOTE_OUTCOME[row.outcome]}
                  </p>
                )}
                {row.violations.length > 0 && (
                  <ul className="note-violations">
                    {row.violations.map((v) => (
                      <li key={v.region}>
                        <span className={`kind kind-${v.kind}`}>{v.kind}</span>{' '}
                        {v.message}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : planted.length > 0 ? (
              <ul className="note-violations">
                {planted.map((v) => (
                  <li key={v.region}>
                    <span className={`kind kind-${v.kind}`}>{v.kind}</span>{' '}
                    {v.fault} → {v.region}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                {inLab
                  ? 'Run the blast radius to check this fault.'
                  : 'Open the lab and run the blast radius to check this fault.'}
              </p>
            )}
            {hint && (
              <p className="note-hint">
                <strong>Look at:</strong> {hint}
              </p>
            )}
          </div>
        );
      })}
      <p className="chaos-note-links">
        <a href={href(other, { faults })}>Compare with {other} boundaries</a>
        {!inLab && (
          <>
            <span aria-hidden="true"> · </span>
            <a href={href(layout)}>Stop chaos</a>
          </>
        )}
      </p>
    </div>
  );
}
