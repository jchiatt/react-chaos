import '@fontsource-variable/inter';
import './kiln/kiln.css';
import './page.css';
import type { AxeLike } from 'react-chaos/gallery';
import { StrictMode, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Gallery,
  readGalleryReplayFromLocation,
  type GalleryReport,
} from 'react-chaos/gallery';
import { cases, inMode } from './cases';
import type { KilnMode } from './kiln';
import { plantedBugs } from './planted';

const PLANTED_SEED = 'kiln-ui';

function readMode(): KilnMode {
  return new URLSearchParams(window.location.search).get('ds') === 'fixed'
    ? 'fixed'
    : 'buggy';
}

function setParam(key: string, value: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(key, value);
  window.history.replaceState(window.history.state, '', url);
}

// Until 2.5 the cases had no ids of their own, and a production build made
// them from its short names. A link from the last such page still opens its
// cell. The case then keeps the old id, since that decides which text it gets.
const OLD_IDS: Record<string, string> = {
  bn: 'button',
  rn: 'badge',
  ln: 'avatar',
  un: 'user-card',
  hn: 'toast',
  zn: 'breadcrumbs',
  vn: 'members-table',
};
const linked = readGalleryReplayFromLocation().case ?? '';
const shownCases = cases.map((c) =>
  c.id === OLD_IDS[linked] ? { ...c, id: linked } : c,
);

function App({ axe }: { axe: AxeLike }) {
  const [mode, setMode] = useState<KilnMode>(readMode);
  const [seed, setSeed] = useState(
    () => readGalleryReplayFromLocation().seed ?? PLANTED_SEED,
  );
  const [report, setReport] = useState<GalleryReport>();
  const wrap = useMemo(() => inMode(mode), [mode]);

  const choose = (next: KilnMode) => {
    setReport(undefined);
    setMode(next);
    setParam('ds', next);
  };
  const reseed = (next: string) => {
    setReport(undefined);
    setSeed(next);
    setParam('gallery-seed', next);
  };

  return (
    <main className="page">
      <header className="page-head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Kiln UI</span>
          <span className="brand-tag">Disaster Gallery</span>
        </div>
        <div className="controls">
          <div className="segmented" role="group" aria-label="Kiln UI version">
            {(['buggy', 'fixed'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => choose(m)}
              >
                {m === 'buggy' ? 'Buggy components' : 'Fixed components'}
              </button>
            ))}
          </div>
          <label className="seed">
            seed
            <input
              value={seed}
              onChange={(event) => reseed(event.target.value)}
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            className="roll"
            onClick={() => reseed(Math.random().toString(36).slice(2, 8))}
          >
            Roll a seed
          </button>
        </div>
      </header>

      <section className="intro">
        <h1>Seven components, seven planted bugs, no baseline image.</h1>
        <p>
          Kiln UI is the tiny design system behind the{' '}
          <a href="https://github.com/jchiatt/react-chaos/tree/master/examples/storefront">
            Kiln storefront
          </a>
          . Each component hides one realistic bug. The gallery renders every
          component under hostile conditions (long translations, unbreakable
          emails, right-to-left text, empty and huge data, failed images, a
          narrow column, 200% text) and outlines what broke in red. Nobody
          approved a screenshot first: the detectors know that cut-off text,
          text over text and a table poking out of its column are broken on
          sight. <strong>Click any cell</strong> to replay it alone, with a link
          that reopens it.
        </p>
      </section>

      <Gallery
        cases={shownCases}
        seed={seed}
        axe={axe}
        wrap={wrap}
        title={mode === 'buggy' ? 'Buggy Kiln UI' : 'Fixed Kiln UI'}
        onReport={setReport}
      />

      <Planted mode={mode} seed={seed} report={report} />
    </main>
  );
}

function Planted({
  mode,
  seed,
  report,
}: {
  mode: KilnMode;
  seed: string;
  report: GalleryReport | undefined;
}) {
  const found = new Set(
    report?.findings.map((f) => `${f.case}|${f.condition}|${f.kind}`) ?? [],
  );
  return (
    <section className="planted">
      <h2>The planted bugs</h2>
      <p className="muted">
        {mode === 'fixed'
          ? report
            ? report.ok
              ? 'Fixed components: every cell is clean. This is the noise check; the CI test asserts it too.'
              : `Fixed components: ${report.summary.findings} unexpected finding${report.summary.findings === 1 ? '' : 's'}.`
            : 'Fixed components: checking every cell…'
          : seed === PLANTED_SEED
            ? 'With seed “kiln-ui” the gallery must find exactly these, no more and no fewer. CI checks the same list in Chromium, Firefox and WebKit.'
            : 'These lists are for seed “kiln-ui”. Another seed rolls other strings, so some cells may differ.'}
      </p>
      <div className="bugs">
        {plantedBugs.map((bug) => {
          const name = cases.find((c) => c.id === bug.case)?.name ?? bug.case;
          return (
            <article key={bug.case} className="bug">
              <div className="bug-case">{name}</div>
              <h3>{bug.title}</h3>
              <p>{bug.why}</p>
              <p>
                <strong>Fix:</strong> {bug.fix}
              </p>
              <ul>
                {bug.findings.map((f) => {
                  const hit = found.has(`${bug.case}|${f.condition}|${f.kind}`);
                  const state =
                    mode === 'fixed' || !report ? 'idle' : hit ? 'hit' : 'miss';
                  return (
                    <li
                      key={`${f.condition}-${f.kind}`}
                      className={`is-${state}`}
                    >
                      <span className="mark">
                        {state === 'hit' ? '✓' : state === 'miss' ? '✗' : '·'}
                      </span>
                      <code>{f.kind}</code> under <code>{f.condition}</code>
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// axe-core is half a megabyte, so it loads in its own chunk.
void import('axe-core').then(({ default: axe }) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App axe={axe} />
    </StrictMode>,
  );
});
