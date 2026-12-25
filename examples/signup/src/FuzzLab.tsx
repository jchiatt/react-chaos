import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatFormFuzz,
  pageDriver,
  type FormFuzzCase,
  type FormFuzzDriver,
  type FormFuzzReport,
} from 'react-chaos/forms';
import { ALL_BUGS, BUGS, fixedQuery, type Bug } from './bugs';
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

/** The address of this page, with a case to type into the form if one is given. */
function address(fixed: ReadonlySet<Bug>, id?: string): string {
  const query = fixedQuery(fixed);
  const added = id && `${query ? '&' : '?'}case=${encodeURIComponent(id)}`;
  return `${window.location.pathname}${query}${added ?? ''}`;
}

export function FuzzLab({
  fixed,
  onToggle,
  form,
  keep,
  reset,
  sent,
}: {
  fixed: ReadonlySet<Bug>;
  onToggle: (bug: Bug) => void;
  form: () => HTMLFormElement | null;
  /** Remembers what is typed in the form, and returns how to put it back. */
  keep: () => (() => void) | undefined;
  reset: () => void;
  sent: () => unknown;
}) {
  const [open, setOpen] = useState(true);
  const [cases, setCases] = useState<FormFuzzCase[]>([]);
  const [report, setReport] = useState<FormFuzzReport | null>(null);
  const [running, setRunning] = useState(false);
  const [replaying, setReplaying] = useState<string | null>(null);
  // What the visitor typed, each as a way to put it back. The fuzzer needs their
  // form; nothing of theirs is dropped for it, and the last goes back first.
  const [drafts, setDrafts] = useState<Array<() => void>>([]);
  // Whether the form holds what the visitor typed, or a case that was replayed.
  const theirs = useRef(true);
  const busy = useRef(false);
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
  useEffect(() => {
    const inForm = (event: Event) => form()?.contains(event.target as Node);
    // Changing a replayed case makes it the visitor's own.
    const edited = (event: Event) => {
      if (!busy.current && inForm(event)) theirs.current = true;
    };
    // While the fuzzer types, nobody else does: it would be gone in a moment.
    // The in-page driver sends none of these.
    const hold = (event: Event) => {
      const leaving = event instanceof KeyboardEvent && event.key === 'Tab';
      if (busy.current && inForm(event) && !leaving) event.preventDefault();
    };
    const hands = ['keydown', 'pointerdown', 'mousedown', 'paste', 'cut'];
    document.addEventListener('input', edited);
    for (const kind of [...hands, 'drop'])
      document.addEventListener(kind, hold, true);
    return () => {
      document.removeEventListener('input', edited);
      for (const kind of [...hands, 'drop'])
        document.removeEventListener(kind, hold, true);
    };
  }, []);

  const expected = useMemo(
    () =>
      ALL_BUGS.filter((bug) => !fixed.has(bug)).flatMap((bug) => PLANTED[bug]),
    [fixed],
  );

  /** Before the fuzzer types into the form: all that has to go back later. */
  function withMine() {
    const mine = theirs.current ? keep() : undefined;
    return mine ? [...drafts, mine] : drafts;
  }

  /** Puts the last of these into a new form, and keeps the others. */
  function putBack(kept: Array<() => void>) {
    reset();
    kept.at(-1)?.();
    setDrafts(kept.slice(0, -1));
    theirs.current = true;
    // The case is gone from the form, so it goes from the address.
    window.history.replaceState(null, '', address(fixed));
  }

  /** Switches a bug, and takes the visitor's own entries along, not a replayed case. */
  function toggle(bug: Bug) {
    if (!theirs.current && drafts.length > 0) putBack(drafts);
    onToggle(bug);
  }

  async function run() {
    const kept = withMine();
    busy.current = true;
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
      putBack(kept);
      busy.current = false;
      setRunning(false);
    }
  }

  async function replay(id: string) {
    // The case stays on the form to be looked at; a button brings theirs back.
    setDrafts(withMine());
    busy.current = true;
    setReplaying(id);
    window.history.replaceState(null, '', address(fixed, id));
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
        only: [id],
        shrink: false,
      });
    } finally {
      theirs.current = false;
      busy.current = false;
      setReplaying(null);
    }
  }

  // `?case=tip/locale-comma` opens the page with that case typed into the form.
  const opened = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('case');
    if (id && !opened.current) void replay(id);
    opened.current = true;
  }, []);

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
                  onClick={() => isFixed && toggle(bug)}
                  disabled={running}
                >
                  Planted
                </button>
                <button
                  aria-pressed={isFixed}
                  onClick={() => !isFixed && toggle(bug)}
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
        {drafts.length > 0 && !running && replaying === null && (
          <button
            className="button"
            onClick={() => {
              // What is in the form now may be theirs as well: then it waits its turn.
              const mine = theirs.current ? keep() : undefined;
              putBack(drafts);
              if (mine) setDrafts([mine, ...drafts.slice(0, -1)]);
            }}
          >
            Put my entries back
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
                    !running && replaying === null && replay(example.id)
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
                    onClick={() =>
                      !running && replaying === null && replay(c.id)
                    }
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
          {/* Its click is the row's. */}
          <button type="button">
            <span className="case-field">{c.field}</span>/{c.tag}
          </button>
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
