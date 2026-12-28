import type { ReactElement } from 'react';

export type MarkKind = 'up' | 'down' | 'back' | 'broken' | 'unknown';

const shapes: Record<MarkKind, ReactElement> = {
  up: <circle cx="10" cy="10" r="6.5" fill="currentColor" />,
  down: (
    <circle
      cx="10"
      cy="10"
      r="5.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
    />
  ),
  back: (
    <path
      d="M10 17.5V4M4.5 9.5 10 4l5.5 5.5"
      stroke="currentColor"
      strokeWidth="2.25"
      fill="none"
    />
  ),
  broken: (
    <path
      d="m4.5 4.5 11 11m0-11-11 11"
      stroke="currentColor"
      strokeWidth="3.25"
      fill="none"
    />
  ),
  unknown: <circle cx="10" cy="10" r="1.75" fill="currentColor" />,
};

const words: Record<MarkKind, string> = {
  up: 'up',
  down: 'down, as expected',
  back: 'down, then up again',
  broken: 'broken',
  unknown: 'not tried',
};

/** One mark of a report. `label` replaces the words a screen reader hears; '' leaves them out. */
export function Mark({ kind, label }: { kind: MarkKind; label?: string }) {
  const said = label ?? words[kind];
  return (
    <span className={`mark mark-${kind}`}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        {shapes[kind]}
      </svg>
      {said && <span className="sr-only">{said}</span>}
    </span>
  );
}
