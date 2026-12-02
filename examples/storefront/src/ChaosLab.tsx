import { useEffect, useState } from 'react';
import {
  formatBlastRadius,
  type BlastRadiusReport,
  type BlastRadiusRow,
} from 'react-chaos/experiment';
import type { Layout } from './Store';
import { plantedBugs, sweepStore } from './sweep';

/** Builds a link to this page with the given layout and chaos settings. */
function href(layout: Layout, chaos: { fault?: string; seed?: string } = {}) {
  const params = new URLSearchParams();
  if (layout === 'fixed') params.set('layout', 'fixed');
  if (chaos.fault !== undefined) params.set('chaos-fault', chaos.fault);
  if (chaos.seed !== undefined) params.set('chaos', chaos.seed);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ''}`;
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
  const [open, setOpen] = useState(true);
  const [rows, setRows] = useState<BlastRadiusRow[]>([]);
  const [report, setReport] = useState<BlastRadiusReport | null>(null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [seedDraft, setSeedDraft] = useState(seed ?? '');
  // On wide screens the store moves over to make room for the open lab.
  useEffect(() => {
    document.body.classList.toggle('lab-open', open);
  }, [open]);

  async function run() {
    setRunning(true);
    setRows([]);
    setReport(null);
    setCopied(false);
    // The sweep mounts the store again and again into this hidden container,
    // in this real browser, while the page you see stays untouched.
    const host = document.body.appendChild(document.createElement('div'));
    host.className = 'lab-sandbox';
    host.setAttribute('aria-hidden', 'true');
    host.inert = true;
    try {
      setReport(
        await sweepStore(layout, host, {
          onRow: (row) => setRows((done) => [...done, row]),
        }),
      );
    } finally {
      host.remove();
      setRunning(false);
    }
  }

  const regions = report
    ? report.regions.map((region) => region.id)
    : Object.keys(rows[0]?.regions ?? {});
  const mode = faults
    ? `Replaying fault ${faults.map((f) => `“${f}”`).join(', ')}`
    : seed !== undefined
      ? `Seeded chaos “${seed}”`
      : 'Chaos off';

  if (!open) {
    return (
      <button className="lab-toggle" onClick={() => setOpen(true)}>
        🐒 Chaos Lab
      </button>
    );
  }

  return (
    <section className="lab" aria-label="Chaos Lab">
      <header className="lab-header">
        <div>
          <h2>🐒 Chaos Lab</h2>
          <p className="lab-mode">{mode}</p>
        </div>
        <button
          className="lab-close"
          onClick={() => setOpen(false)}
          aria-label="Close the Chaos Lab"
        >
          ×
        </button>
      </header>

      <div className="lab-controls">
        <div className="segmented" role="group" aria-label="Boundaries">
          {(['buggy', 'fixed'] as const).map((option) => (
            <a
              key={option}
              href={href(option)}
              aria-current={layout === option ? 'true' : undefined}
            >
              {option === 'buggy' ? 'Buggy boundaries' : 'Fixed boundaries'}
            </a>
          ))}
        </div>
        <button className="button primary" onClick={run} disabled={running}>
          {running ? 'Sweeping…' : 'Run blast radius'}
        </button>
      </div>

      {(rows.length > 0 || running) && (
        <div className="matrix-wrap">
          <table className="matrix">
            <thead>
              <tr>
                <th className="corner">fault ↓ region →</th>
                {regions.map((id) => (
                  <th key={id} className="region">
                    <span>{id}</span>
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const broken = new Map(
                  row.violations.map((v) => [v.region, v.kind]),
                );
                return (
                  <tr
                    key={row.fault}
                    className={`row-${row.outcome}`}
                    title={`Open the store with only “${row.fault}” failing`}
                    onClick={() =>
                      window.location.assign(href(layout, { fault: row.fault }))
                    }
                  >
                    <th className="fault">
                      <a href={href(layout, { fault: row.fault })}>
                        {row.fault}
                      </a>
                    </th>
                    {regions.map((id) => {
                      const kind = broken.get(id);
                      const state =
                        row.outcome === 'unreached'
                          ? 'unreached'
                          : kind
                            ? 'violation'
                            : row.regions[id];
                      return (
                        <td key={id}>
                          <span
                            className={`dot dot-${state}`}
                            title={`${id}: ${kind ?? state}`}
                          />
                        </td>
                      );
                    })}
                    <td className="outcome">{row.outcome}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="legend">
            <span className="dot dot-up" /> up <span className="dot dot-down" />{' '}
            down, allowed <span className="dot dot-violation" /> hypothesis
            broken <span className="dot dot-unreached" /> never fired · click a
            row to replay it
          </p>
        </div>
      )}

      {report && (
        <div className="lab-report">
          <p className={report.ok ? 'verdict ok' : 'verdict bad'}>
            {report.ok
              ? `All ${report.summary.faults} faults contained.`
              : `${report.summary.violated} of ${report.summary.faults} faults spread past their boundaries.`}
            <button
              className="button small"
              onClick={async () => {
                await navigator.clipboard.writeText(formatBlastRadius(report));
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy as text'}
            </button>
          </p>
          {report.problems.map((problem) => (
            <p key={problem} className="problem">
              {problem}
            </p>
          ))}
          {report.violations.length > 0 && (
            <ul className="violations">
              {report.violations.map((v) => (
                <li key={`${v.fault}-${v.region}`}>
                  <span className={`kind kind-${v.kind}`}>{v.kind}</span>{' '}
                  <a href={href(layout, { fault: v.fault })}>{v.fault}</a> →{' '}
                  <strong>{v.region}</strong>
                  <p className="muted">{v.message}</p>
                </li>
              ))}
            </ul>
          )}
          {layout === 'buggy' && report.violations.length > 0 && (
            <div className="bugs">
              <h3>What went wrong</h3>
              {plantedBugs.map((bug) => (
                <article key={bug.title}>
                  <h4>{bug.title}</h4>
                  <p>{bug.why}</p>
                  <p>
                    <strong>Fix:</strong> {bug.fix}
                  </p>
                </article>
              ))}
              <a className="button primary" href={href('fixed')}>
                Switch to the fixed boundaries
              </a>
            </div>
          )}
        </div>
      )}

      <form
        className="lab-seed"
        onSubmit={(event) => {
          event.preventDefault();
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
        <button className="button small" type="submit">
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
        {(seed !== undefined || faults) && (
          <a className="button small ghost" href={href(layout)}>
            Stop chaos
          </a>
        )}
      </form>
    </section>
  );
}
