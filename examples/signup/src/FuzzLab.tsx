import { useEffect, useMemo, useState } from 'react';
import {
  formatFormFuzz,
  pageDriver,
  type FormFuzzCase,
  type FormFuzzDriver,
  type FormFuzzReport,
} from 'react-chaos/forms';
import { ALL_BUGS, BUGS, type Bug } from './bugs';
import { fuzzSignup, PLANTED } from './fuzz';

const KIND_LABEL: Record<string, string> = {
  'silent-rewrite': 'silent rewrite',
  'ui-accepts-invalid': 'form accepts invalid',
  'ui-rejects-valid': 'form rejects valid',
  'unannounced-error': 'unannounced error',
  'payload-mismatch': 'payload mismatch',
  crash: 'crash',
  'suspect-accept': 'suspect accept',
};

/** Types one character at a time with a pause, so a replay can be watched. */
function slow(driver: FormFuzzDriver, ms: number): FormFuzzDriver {
  const wait = () => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    ...driver,
    async type(selector, text) {
      for (const char of text) {
        await driver.type(selector, char);
        await wait();
      }
    },
    async insert(selector, text) {
      await wait();
      await driver.insert(selector, text);
      await wait();
    },
  };
}

function quote(text: string): string {
  if (text === '') return '(empty)';
  const chars = Array.from(text);
  const shown = chars.length > 28 ? `${chars.slice(0, 26).join('')}…` : text;
  return (
    JSON.stringify(shown).slice(1, -1) +
    (chars.length > 28 ? ` (${text.length})` : '')
  );
}

function value(v: unknown): string {
  if (typeof v === 'string') return quote(v);
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  return JSON.stringify(v) ?? String(v);
}

export function FuzzLab({
  fixed,
  onToggle,
  form,
  reset,
  sent,
}: {
  fixed: ReadonlySet<Bug>;
  onToggle: (bug: Bug) => void;
  form: () => HTMLFormElement | null;
  reset: () => void;
  sent: () => unknown;
}) {
  const [open, setOpen] = useState(true);
  const [cases, setCases] = useState<FormFuzzCase[]>([]);
  const [report, setReport] = useState<FormFuzzReport | null>(null);
  const [running, setRunning] = useState(false);
  const [replaying, setReplaying] = useState<string | null>(null);
  const [showPasses, setShowPasses] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('lab-open', open);
  }, [open]);
  // A changed form makes the last report stale.
  useEffect(() => {
    setCases([]);
    setReport(null);
  }, [fixed]);

  const expected = useMemo(
    () =>
      ALL_BUGS.filter((bug) => !fixed.has(bug)).flatMap((bug) => PLANTED[bug]),
    [fixed],
  );

  async function run() {
    setRunning(true);
    setCases([]);
    setReport(null);
    setCopied(false);
    try {
      // The fuzzer types into the form you can see, in this browser.
      const result = await fuzzSignup(fixed, {
        driver: pageDriver(),
        form,
        reset,
        sent,
        onCase: (c) => setCases((done) => [...done, c]),
      });
      setReport(result);
    } finally {
      setRunning(false);
    }
  }

  async function replay(c: FormFuzzCase) {
    setReplaying(c.id);
    document
      .querySelector('.panel')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    try {
      // The same case, slowly: watch the browser rewrite the input as it lands.
      await fuzzSignup(fixed, {
        driver: slow(pageDriver(), 60),
        form,
        reset,
        sent,
        only: [c.id],
        shrink: false,
      });
    } finally {
      setReplaying(null);
    }
  }

  const causes = report?.causes ?? [];
  // Once the run is done, list the cases in the order of the causes above them.
  const rank = (c: FormFuzzCase) => {
    const i = causes.findIndex((cause) => cause.cause === c.findings[0]?.cause);
    return i < 0 ? causes.length : i;
  };
  const ordered = report ? [...cases].sort((a, b) => rank(a) - rank(b)) : cases;
  const shown = showPasses
    ? ordered
    : ordered.filter((c) => c.outcome !== 'pass');
  const findingCount = cases.filter((c) => c.outcome === 'finding').length;

  if (!open) {
    return (
      <button className="lab-toggle" onClick={() => setOpen(true)}>
        🧪 Fuzz Lab
      </button>
    );
  }

  return (
    <aside className="lab" aria-label="Fuzz Lab">
      <header className="lab-header">
        <div>
          <h2>🧪 Fuzz Lab</h2>
          <p className="lab-sub">
            <code>react-chaos/forms</code> types hostile input into the real
            form and compares three verdicts: the schema's, the form's, and what
            was sent.
          </p>
        </div>
        <button
          className="lab-close"
          onClick={() => setOpen(false)}
          aria-label="Close the Fuzz Lab"
        >
          ×
        </button>
      </header>

      <ol className="bugs">
        {ALL_BUGS.map((bug, index) => {
          const isFixed = fixed.has(bug);
          return (
            <li key={bug} className={isFixed ? 'bug fixed' : 'bug planted'}>
              <div className="bug-text">
                <p className="bug-title">
                  <span className="bug-number">{index + 1}</span>
                  {BUGS[bug].title}
                </p>
                <p className="bug-detail">
                  {isFixed ? BUGS[bug].fixed : BUGS[bug].planted}
                </p>
              </div>
              <div
                className="segmented"
                role="group"
                aria-label={`Bug ${index + 1}`}
              >
                <button
                  aria-pressed={!isFixed}
                  onClick={() => isFixed && onToggle(bug)}
                  disabled={running}
                >
                  Planted
                </button>
                <button
                  aria-pressed={isFixed}
                  onClick={() => !isFixed && onToggle(bug)}
                  disabled={running}
                >
                  Fixed
                </button>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="lab-controls">
        <button
          className="button primary"
          onClick={run}
          disabled={running || replaying !== null}
        >
          {running ? `Fuzzing… ${cases.length} cases` : 'Fuzz this form'}
        </button>
        {report && (
          <button
            className="button"
            onClick={() =>
              navigator.clipboard
                .writeText(formatFormFuzz(report))
                .then(() => setCopied(true))
            }
          >
            {copied ? 'Copied' : 'Copy as text'}
          </button>
        )}
      </div>

      {report && (
        <div className={`verdict ${report.ok ? 'ok' : 'bad'}`}>
          <strong>
            {report.ok
              ? 'No disagreements.'
              : `${report.summary.findings} findings from ${report.summary.causes} causes.`}
          </strong>{' '}
          {report.summary.cases} cases, {report.summary.passed} passed ·{' '}
          {report.browser} · {report.driver} driver
          {report.problems.map((problem) => (
            <p key={problem} className="problem">
              {problem}
            </p>
          ))}
          <p className="expect">
            {expected.length === 0
              ? 'Every bug is fixed, so CI expects zero findings.'
              : `CI expects exactly ${expected.length} causes from the ${ALL_BUGS.length - fixed.size} planted ${ALL_BUGS.length - fixed.size === 1 ? 'bug' : 'bugs'}: `}
            {expected.length > 0 &&
              (expected.every((cause) =>
                causes.some((c) => c.cause === cause),
              ) && causes.length === expected.length
                ? 'this run found exactly those.'
                : `this run found ${causes.length}. Different browsers can differ; CI checks Chromium and Firefox.`)}
          </p>
        </div>
      )}

      {causes.length > 0 && (
        <ul className="causes">
          {causes.map((cause) => {
            const example = cases.find((c) => c.id === cause.example.case)!;
            return (
              <li key={cause.cause}>
                <button
                  className={
                    replaying === example.id ? 'cause active' : 'cause'
                  }
                  title={`Type ${example.id} into the form`}
                  onClick={() =>
                    !running && replaying === null && replay(example)
                  }
                >
                  <span className={`kind kind-${cause.kind}`}>
                    {KIND_LABEL[cause.kind]}
                  </span>
                  <span className="cause-text">{cause.cause}</span>
                  <span className="cause-count">
                    {cause.cases.length}{' '}
                    {cause.cases.length === 1 ? 'case' : 'cases'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {cases.length > 0 && (
        <>
          <div className="table-head">
            <p>
              {findingCount} of {cases.length} cases disagree. Click a cause or
              a row to watch it typed into the form.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={showPasses}
                onChange={(event) => setShowPasses(event.currentTarget.checked)}
              />
              Show passes
            </label>
          </div>
          <div className="cases-wrap">
            <table className="cases">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Typed → held</th>
                  <th>Schema</th>
                  <th>Form</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <CaseRow
                    key={c.id}
                    c={c}
                    active={replaying === c.id}
                    onClick={() => !running && replaying === null && replay(c)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="lab-note">
        This panel runs the fuzzer in your browser with the in-page driver,
        which types through the browser's own editing. CI runs the same cases
        with Playwright in Chromium and Firefox: <code>npm test</code>.
      </p>
    </aside>
  );
}

function CaseRow({
  c,
  active,
  onClick,
}: {
  c: FormFuzzCase;
  active: boolean;
  onClick: () => void;
}) {
  const schemaOk = c.schema.dom.ok;
  const formOk = c.ui.submitted;
  const disagree = schemaOk !== formOk;
  const rewritten = c.rewrite === 'changed' || c.rewrite === 'truncated';
  const finding = c.findings[0];
  return (
    <>
      <tr
        className={`case ${c.outcome}${active ? ' active' : ''}`}
        onClick={onClick}
        title={finding ? finding.message : c.about}
      >
        <th scope="row">
          <span className="case-field">{c.field}</span>/{c.tag}
        </th>
        <td className={rewritten ? 'cell rewrite' : 'cell'}>
          <code>{quote(c.input)}</code>
          {c.dom !== c.input && (
            <>
              {' → '}
              <code>{quote(c.dom)}</code>
            </>
          )}
        </td>
        <td className={`cell ${disagree ? 'disagree' : ''}`}>
          {schemaOk ? `✓ ${value(c.schema.dom.output)}` : '✗'}
        </td>
        <td className={`cell ${disagree ? 'disagree' : ''}`}>
          {formOk
            ? `sent ${value(c.sent)}`
            : c.ui.message
              ? `✗ “${c.ui.message}”`
              : '✗ blocked'}
        </td>
      </tr>
      {c.findings.map((f) => (
        <tr key={f.kind} className="finding-row" onClick={onClick}>
          <td colSpan={4}>
            <span className={`kind kind-${f.kind}`}>{KIND_LABEL[f.kind]}</span>{' '}
            {f.message}
            {f.minimal !== undefined && (
              <span className="minimal">
                {' '}
                · shrunk to <code>{quote(f.minimal)}</code>
              </span>
            )}
          </td>
        </tr>
      ))}
    </>
  );
}
