import type { ConditionId, FindingKind } from 'react-chaos/gallery';

export interface PlantedBug {
  case: string;
  title: string;
  why: string;
  fix: string;
  /** What the gallery must find in buggy mode with seed "kiln-ui", and nothing more. */
  findings: { condition: ConditionId; kind: FindingKind }[];
}

const each = (kind: FindingKind, conditions: ConditionId[]) =>
  conditions.map((condition) => ({ condition, kind }));

/** One planted bug per Kiln UI component, and exactly what it breaks. */
export const plantedBugs: PlantedBug[] = [
  {
    case: 'button',
    title: 'A button that cannot grow',
    why: 'A fixed 128 px width with nowrap and overflow hidden. A translation, an email or 200% text is cut off, and in a column narrower than 128 px the button sticks out of it.',
    fix: 'min-width: min(128px, 100%), max-width: 100%, and labels that wrap.',
    findings: [
      ...each('clipped', ['long-text', 'unbreakable', 'font-200']),
      ...each('escapes-container', ['narrow']),
    ],
  },
  {
    case: 'badge',
    title: 'A pretty token that fails contrast',
    why: 'The muted clay text on its tint is about 2:1, below WCAG AA’s 4.5:1. It breaks in the base cell, so every other column marks it “as in base” and counts it once.',
    fix: 'The darker clay token.',
    findings: each('axe', ['base']),
  },
  {
    case: 'avatar',
    title: 'No fallback for a missing photo',
    why: 'Always an <img>, so a failed or missing photo leaves the browser’s broken-image box.',
    fix: 'Show initials when there is no src or it fails to load.',
    findings: each('broken-image', ['empty', 'img-404']),
  },
  {
    case: 'user-card',
    title: 'An ellipsis that hides the name for good',
    why: 'Long names are cut with an ellipsis and nothing offers the rest: no title, no tooltip. At half width or 200% text even “Ann Lee” is cut.',
    fix: 'The full name in title.',
    findings: each('truncated', [
      'long-text',
      'unbreakable',
      'narrow',
      'font-200',
    ]),
  },
  {
    case: 'toast',
    title: 'An action positioned over the message',
    why: 'The action button is absolutely positioned over a right padding sized for “Undo”. Any longer label lands on the message text.',
    fix: 'A flex row, so the message makes room for the action.',
    findings: each('overlap', ['long-text', 'unbreakable', 'pseudo', 'emoji']),
  },
  {
    case: 'breadcrumbs',
    title: 'A trail that assumes a current page',
    why: 'It reads the last item’s label without checking there is one, so an empty trail throws.',
    fix: 'Render nothing when there is nothing to show.',
    findings: each('crash', ['empty']),
  },
  {
    case: 'members-table',
    title: 'A table that pushes out of its column',
    why: 'The email column never wraps and there is no scroll wrapper, so long text, 200% text or a phone-width column push the table out of the page.',
    fix: 'Break addresses anywhere, inside a horizontally scrolling wrapper.',
    findings: each('escapes-container', [
      'long-text',
      'unbreakable',
      'narrow',
      'font-200',
    ]),
  },
];
