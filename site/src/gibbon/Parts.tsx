import { useEffect, useRef, type ReactNode } from 'react';
import { BEATS, startTune } from './tune';

/** The record sleeve: the marks of a report, one of them down. */
function Sleeve() {
  const dots = Array.from({ length: 25 }, (_, i) => ({
    x: 20 + (i % 5) * 20,
    y: 20 + Math.floor(i / 5) * 20,
  }));
  return (
    <svg className="g-sleeve" viewBox="0 0 120 120" aria-hidden="true">
      <rect width="120" height="120" rx="6" fill="#f6c634" />
      {dots.map(({ x, y }, i) =>
        i === 13 ? (
          <circle
            key={i}
            cx={x}
            cy={y}
            r="5.5"
            fill="none"
            stroke="#2a1d06"
            strokeWidth="3"
          />
        ) : (
          <circle key={i} cx={x} cy={y} r="7" fill="#2a1d06" />
        ),
      )}
    </svg>
  );
}

export function Track({
  title,
  artist,
  beat = 0,
  onLoad,
}: {
  title: string;
  artist: string;
  beat?: number;
  /** Hears `true` when there is a song to play, and `false` when it is gone. */
  onLoad?: ((loaded: boolean) => void) | undefined;
}) {
  useEffect(() => {
    onLoad?.(true);
    return () => onLoad?.(false);
  }, []);
  return (
    <div className="g-now">
      <Sleeve />
      <div className="g-words">
        <p className="g-title">{title}</p>
        <p className="g-quiet">{artist}</p>
        <div className="g-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${(beat + 1) / BEATS})` }} />
        </div>
      </div>
    </div>
  );
}

/** Owns the sound: when this button goes, so does the music, and without a song it has nothing to play. */
export function Play({
  playing,
  loaded = true,
  onToggle,
  onBeat,
  beat = 0,
}: {
  playing: boolean;
  loaded?: boolean;
  onToggle: () => void;
  onBeat?: ((beat: number) => void) | undefined;
  beat?: number;
}) {
  const latest = useRef({ beat, onBeat });
  useEffect(() => {
    latest.current = { beat, onBeat };
  });
  useEffect(() => {
    if (!playing || !loaded) return;
    return startTune(latest.current.beat, (next) =>
      latest.current.onBeat?.(next),
    );
  }, [playing, loaded]);
  return (
    <button type="button" className="g-toggle" onClick={onToggle}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        {playing ? (
          <path d="M4 3h4v14H4zM12 3h4v14h-4z" fill="currentColor" />
        ) : (
          <path d="M5 2.5 17 10 5 17.5z" fill="currentColor" />
        )}
      </svg>
      {playing ? 'Pause' : 'Play'}
    </button>
  );
}

export function Lyrics({ lines, line }: { lines: string[]; line?: number }) {
  return (
    <Titled title="Lyrics">
      <ol className="g-lines">
        {lines.map((text, i) => (
          <li key={i} className={i === line ? 'is-now' : undefined}>
            {text}
          </li>
        ))}
      </ol>
    </Titled>
  );
}

export function Queue({
  tracks,
}: {
  tracks: Array<{ title: string; artist: string }>;
}) {
  return (
    <Titled title="Up next">
      <ol className="g-rows">
        {tracks.map(({ title, artist }, i) => (
          <li key={i}>
            <span>{title}</span> <span className="g-quiet">{artist}</span>
          </li>
        ))}
      </ol>
    </Titled>
  );
}

export function Friends({
  people,
}: {
  people: Array<{ name: string; song: string }>;
}) {
  return (
    <Titled title="Friends">
      <ul className="g-rows">
        {people.map(({ name, song }, i) => (
          <li key={i}>
            <span>{name}</span> <span className="g-quiet">{song}</span>
          </li>
        ))}
      </ul>
    </Titled>
  );
}

function Titled({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h2 className="g-heading">{title}</h2>
      {children}
    </>
  );
}
