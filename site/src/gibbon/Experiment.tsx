import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ChaosProvider,
  readChaosFaultsFromLocation,
  readChaosSeedFromLocation,
  shouldFail,
} from 'react-chaos';
import { Mark } from '../components/Mark';
import { Gibbon } from './Gibbon';
import { judge, type Verdict } from './judge';
import {
  BOUNDARIES,
  PROBABILITY,
  REGIONS,
  SITES,
  type Boundaries,
  type Region,
  type Site,
} from './parts';

/** What is made to fail now: whatever a seed picks, or named parts. */
type Chaos = { seed: string } | { faults: string[] };
type Row = Record<Region, Verdict>;
/** What the player looked like, and what had been made to fail. */
interface Seen {
  chaos?: Chaos | undefined;
  failed: readonly string[];
  row?: Row;
}

const failing = (chaos: Chaos | undefined): string[] => {
  if (!chaos) return [];
  if ('faults' in chaos) return chaos.faults.filter((id) => isSite(id));
  return SITES.filter((id) =>
    shouldFail({ seed: chaos.seed, id, probability: PROBABILITY }),
  );
};
const isSite = (id: string): id is Site => SITES.includes(id as Site);

/** Rolls seeds until one fails exactly one part, and one that `suits`. */
function rollSeed(suits: (failed: string) => boolean): string {
  for (;;) {
    const seed = Math.random().toString(36).slice(2, 6);
    const [failed, ...more] = failing({ seed });
    if (failed && more.length === 0 && suits(failed)) return seed;
  }
}

function query(chaos: Chaos | undefined, boundaries: Boundaries): string {
  const search = new URLSearchParams();
  if (chaos && 'seed' in chaos) search.set('chaos', chaos.seed);
  if (chaos && 'faults' in chaos)
    for (const id of chaos.faults) search.append('chaos-fault', id);
  if (boundaries !== 'feature') search.set('boundaries', boundaries);
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** `install` and `report` are the words of the page that belong between its parts. */
export function Experiment({
  install,
  report,
}: {
  install?: ReactNode;
  report?: ReactNode;
}) {
  const app = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [boundaries, setBoundaries] = useState<Boundaries>('feature');
  const [chaos, setChaos] = useState<Chaos>();
  const [seen, setSeen] = useState<Seen>({ failed: [] });
  const [rows, setRows] = useState<Partial<Record<Site, Row>>>({});
  const sweeps = useRef(0);
  const [sweeping, setSweeping] = useState(false);
  const [copied, setCopied] = useState(false);

  // The page is made ahead of time, so the address is read once it is running.
  useEffect(() => {
    const wanted = new URLSearchParams(location.search).get('boundaries');
    if (wanted && wanted in BOUNDARIES) setBoundaries(wanted as Boundaries);
    const faults = readChaosFaultsFromLocation()?.filter(isSite);
    const seed = readChaosSeedFromLocation();
    if (faults?.length) setChaos({ faults });
    else if (seed !== undefined) setChaos({ seed });
    setReady(true);
  }, []);

  // Look at what is really left in the player, then judge it. A boundary lets
  // go of the last error only after the next part has crashed, so one glance is
  // too early: keep watching.
  useEffect(() => {
    if (!ready) return;
    const failed = failing(chaos);
    const look = () => {
      const row = judge(
        failed,
        (region) => !!app.current?.querySelector(`[data-region="${region}"]`),
      );
      setSeen({ chaos, failed, row });
      const [only, ...more] = failed;
      if (only && isSite(only) && more.length === 0)
        setRows((known) => ({ ...known, [only]: row }));
    };
    const watch = new MutationObserver(look);
    watch.observe(app.current!, { childList: true, subtree: true });
    const first = setTimeout(look);
    history.replaceState(
      history.state,
      '',
      location.pathname + query(chaos, boundaries) + location.hash,
    );
    setCopied(false);
    return () => {
      clearTimeout(first);
      watch.disconnect();
    };
  }, [ready, chaos, boundaries]);

  const move = (next: Boundaries) => {
    sweeps.current++; // one that is under way is about the old boundaries
    setSweeping(false);
    setRows({});
    setBoundaries(next);
  };

  const sweep = async () => {
    const mine = ++sweeps.current;
    const host = document.createElement('div');
    host.className = 'sweep-host';
    host.inert = true;
    document.body.append(host);
    setSweeping(true);
    try {
      const { runBlastRadius } = await import('react-chaos/experiment');
      await runBlastRadius(<Gibbon boundaries={boundaries} />, {
        mount(element) {
          const root = createRoot(
            host.appendChild(document.createElement('div')),
          );
          root.render(element);
          return () => root.unmount();
        },
        onRow({ fault, regions, violations }) {
          if (mine !== sweeps.current) return;
          const broken = new Set(violations.map(({ region }) => region));
          const row = REGIONS.map((id) => [
            id,
            broken.has(id) ? 'broken' : regions[id],
          ]);
          setRows((known) => ({ ...known, [fault]: Object.fromEntries(row) }));
        },
      });
    } finally {
      host.remove();
      if (mine === sweeps.current) setSweeping(false);
    }
  };

  const link = ready ? location.origin + '/' + query(chaos, boundaries) : '/';

  return (
    <>
      <div className="x-press">
        <button
          type="button"
          className="button button-big"
          disabled={!ready}
          onClick={() =>
            setChaos({
              // The first time it is the lyrics, as the page asked.
              seed: rollSeed((id) =>
                chaos ? id !== failing(chaos)[0] : id === 'lyrics',
              ),
            })
          }
        >
          {chaos ? 'Break another' : 'Break something'}
        </button>
        {chaos && (
          <button
            type="button"
            className="button button-plain"
            onClick={() => setChaos(undefined)}
          >
            Put it back
          </button>
        )}
      </div>

      <div className="x-show">
        <Outcome {...seen} />
        <div
          className="x-stage"
          data-broken={
            seen.row &&
            REGIONS.filter((id) => seen.row![id] === 'broken').join(' ')
          }
        >
          <p className="g-bar" aria-hidden="true">
            Gibbon
          </p>
          <div ref={app} role="group" aria-label="Gibbon, a small music player">
            <ChaosProvider
              enabled={chaos !== undefined}
              seed={chaos && 'seed' in chaos ? chaos.seed : undefined}
              faults={chaos && 'faults' in chaos ? chaos.faults : undefined}
              probability={PROBABILITY}
            >
              <Gibbon boundaries={boundaries} attempt={chaos} />
            </ChaosProvider>
          </div>
        </div>
        <div className="x-replay">
          {chaos && (
            <p>
              {'seed' in chaos ? (
                <>
                  Seed <code>{chaos.seed}</code>. This link breaks the same part
                  again:
                </>
              ) : (
                <>This link breaks the same part again:</>
              )}{' '}
              <a href={link}>{link.replace(/^https?:\/\//, '')}</a>{' '}
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(link)
                    .then(() => setCopied(true))
                }
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </p>
          )}
        </div>
        <fieldset className="x-boundaries">
          <legend>Error boundaries</legend>
          {(Object.keys(BOUNDARIES) as Boundaries[]).map((id) => (
            <label key={id}>
              <input
                type="radio"
                name="boundaries"
                value={id}
                checked={boundaries === id}
                disabled={!ready}
                onChange={() => move(id)}
              />
              <span>{BOUNDARIES[id]}</span>
            </label>
          ))}
        </fieldset>
      </div>

      {install}

      {report}
      <div className="x-report">
        <Report
          rows={rows}
          current={seen.failed.length === 1 ? seen.failed[0] : undefined}
          onFail={(site) => setChaos({ faults: [site] })}
          disabled={!ready}
        />
        <button
          type="button"
          className="button"
          disabled={!ready || sweeping}
          onClick={() => void sweep()}
        >
          {sweeping ? 'Sweeping…' : 'Break every part in turn'}
        </button>
      </div>
    </>
  );
}

const NAMES: Record<Region, string> = {
  track: 'the track',
  play: 'the play button',
  lyrics: 'the lyrics',
  queue: 'the queue',
  friends: 'your friends',
};

function list(ids: readonly string[]): string {
  const names = ids.map((id) => NAMES[id as Region]);
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Says in a sentence what the failure did. */
export function Outcome({ chaos, failed, row }: Seen) {
  let kind: 'up' | 'down' | 'broken' = 'up';
  let text = 'Everything is up. Dashed lines are error boundaries.';
  if (chaos && row) {
    const lost = REGIONS.filter((id) => row[id] === 'broken' && id !== 'play');
    const crashed = `${sentence(list(failed))} crashed`;
    if (failed.length === 0) {
      text = 'This seed breaks nothing. Try another.';
    } else if (lost.length) {
      kind = 'broken';
      text = `${crashed} and took ${list(lost)} down too.`;
    } else if (row.play === 'broken') {
      kind = 'broken';
      text = `${crashed}. The play button is still there, with nothing to play.`;
    } else {
      kind = 'down';
      text = failed.includes('track')
        ? `${crashed} and its play button went with it. The rest still works.`
        : `${crashed}. The rest still works.`;
    }
  }
  return (
    <p className={`x-outcome is-${kind}`} role="status">
      <Mark kind={kind} label="" />
      {text}
    </p>
  );
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The blast radius of what has been tried so far. Each row's name breaks that part. */
export function Report({
  rows,
  current,
  disabled,
  onFail,
}: {
  rows: Partial<Record<Site, Row>>;
  current?: string | undefined;
  disabled?: boolean;
  onFail: (site: Site) => void;
}) {
  return (
    <table className="matrix">
      <caption className="sr-only">
        What is left of the player when each part crashes
      </caption>
      <thead>
        <tr>
          <th scope="col">crashed</th>
          {REGIONS.map((id) => (
            <th scope="col" key={id}>
              {id}
            </th>
          ))}
          <td />
        </tr>
      </thead>
      <tbody>
        {SITES.map((site) => {
          const row = rows[site];
          const contained =
            row && REGIONS.every((region) => row[region] !== 'broken');
          return (
            <tr key={site} className={site === current ? 'is-now' : undefined}>
              <th scope="row">
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Break ${NAMES[site]}`}
                  onClick={() => onFail(site)}
                >
                  {site}
                </button>
                {row && (
                  <span
                    className={`matrix-verdict${contained ? '' : ' alarm'}`}
                  >
                    {contained ? 'contained' : 'violated'}
                  </span>
                )}
              </th>
              {REGIONS.map((region) => (
                <td key={region}>
                  <Mark kind={row?.[region] ?? 'unknown'} />
                </td>
              ))}
              <td className="matrix-end">
                {row &&
                  (contained ? (
                    'contained'
                  ) : (
                    <strong className="alarm">violated</strong>
                  ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
