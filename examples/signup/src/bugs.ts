/**
 * The four planted bugs. Each is a mistake that ships in real forms, and each
 * has a fix the Fuzz Lab can switch on, one at a time.
 */
export type Bug = 'tip' | 'name' | 'website' | 'email';

export const BUGS: Record<
  Bug,
  { title: string; planted: string; fixed: string }
> = {
  tip: {
    title: 'Tip: a number input with z.coerce.number()',
    planted:
      'type="number" drops what it cannot read, so "1,5" arrives as 15 in Chromium and as "" in Firefox, and z.coerce.number() turns "" into 0.',
    fixed:
      'A text input with inputMode="decimal", parsed by a pattern that takes a comma or a dot.',
  },
  name: {
    title: 'Name: maxLength={20} against .max(40)',
    planted:
      'The input cuts at 20 UTF-16 units without a word, though the schema allows 40, and it cuts a family emoji in half.',
    fixed:
      'No maxLength: the schema says when a name is too long, and the form shows it.',
  },
  website: {
    title: 'Website: z.url() accepts javascript:',
    planted:
      "z.url() accepts any scheme, so javascript:alert(1) is stored and sent as a website. React blocks it in this card's link; anything else that renders the stored value as a link might not.",
    fixed: 'z.url({ protocol: /^https?$/ }) accepts web addresses only.',
  },
  email: {
    title: 'Email: an inline check that drifted from the schema',
    planted:
      'The form gates on /^\\S+@\\S+$/ while the server uses z.email(), so ann@localhost is sent; and its error is not linked to the field.',
    fixed:
      'The form gates on the same schema, and marks the field aria-invalid with its error linked by aria-describedby.',
  },
};

export const ALL_BUGS = Object.keys(BUGS) as Bug[];

/** Reads the fixed bugs from the address: `?fixed=tip,name`, or `?form=fixed` for all four. */
export function readFixed(search = window.location.search): Set<Bug> {
  const params = new URLSearchParams(search);
  if (params.get('form') === 'fixed') return new Set(ALL_BUGS);
  const listed = (params.get('fixed') ?? '').split(',');
  return new Set(ALL_BUGS.filter((bug) => listed.includes(bug)));
}

/** The address for these fixes. The club rules stay as they are, mended or not. */
export function fixedQuery(fixed: ReadonlySet<Bug>): string {
  const rules = new URLSearchParams(window.location.search).get('rules');
  return [bugsQuery(fixed), rules && `rules=${encodeURIComponent(rules)}`]
    .filter(Boolean)
    .map((part, i) => `${i ? '&' : '?'}${part}`)
    .join('');
}

function bugsQuery(fixed: ReadonlySet<Bug>): string {
  if (fixed.size === ALL_BUGS.length) return 'form=fixed';
  if (fixed.size === 0) return '';
  return `fixed=${ALL_BUGS.filter((bug) => fixed.has(bug)).join(',')}`;
}
