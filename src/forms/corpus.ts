import type { FormFuzzEntry, FormFuzzField, FormFuzzGroup } from './types';

/**
 * Inputs a schema should almost never accept. A case whose schema accepts one
 * is a `suspect-accept` finding, unless `allow` waives it.
 *
 * - `blank`: only spaces or invisible characters, in a field whose schema
 *   rejects the empty string. `.min(1)` without `.trim()`.
 * - `empty-number`: a blank input parsed as a number, as `z.coerce.number()`
 *   turns `""` into 0.
 * - `script-url`: a `javascript:`, `vbscript:` or `data:` URL.
 * - `hex-number`: `0x10` parsed as the number 16.
 * - `non-finite`: `Infinity`, `NaN` or `1e309` parsed as a number.
 * - `impossible-date`: a date that does not exist, such as February 30.
 */
export type FormFuzzSuspect =
  | 'blank'
  | 'empty-number'
  | 'script-url'
  | 'hex-number'
  | 'non-finite'
  | 'impossible-date';

/** A field as the corpus sees it. */
export interface CorpusField {
  limits: FormFuzzField['limits'];
  type: string;
  group: FormFuzzGroup;
}

export interface CorpusEntry {
  tag: string;
  groups: readonly FormFuzzGroup[];
  /**
   * The input, or a function of the field: `undefined` when the entry does
   * not apply, `null` when it would be longer than form fuzz builds.
   */
  input: string | ((field: CorpusField) => string | null | undefined);
  entry?: FormFuzzEntry;
  suspect?: FormFuzzSuspect;
  /** The input's exact length or shape is the point: do not shrink it. */
  exact?: boolean;
  about: string;
}

const TEXT: FormFuzzGroup[] = ['text', 'email', 'url', 'tel'];
const FAMILY = '👨‍👩‍👧‍👦';
const NAME = 'Annabelle Okonkwo-Lindqvist de la Cruz y Montenegro ';

/**
 * The longest boundary input form fuzz builds, in UTF-16 units. A schema or
 * input limit past it leaves its boundary cases out, with a note.
 */
export const LONGEST_BOUNDARY = 10_000;

/** `length` UTF-16 units of a realistic name, or `null` past the longest boundary. */
function letters(length: number): string | null {
  if (length > LONGEST_BOUNDARY) return null;
  return NAME.repeat(Math.ceil(length / NAME.length) + 1)
    .slice(0, length)
    .replace(/ $/, 'x');
}

const minLength = (f: CorpusField) => f.limits.minLength;
const maxLength = (f: CorpusField) => f.limits.maxLength;
const attr = (f: CorpusField) => f.limits.maxlengthAttribute;
const stringy = (f: CorpusField) => f.group === 'text' || f.group === 'tel';

/**
 * The corpus: about 110 hostile inputs, each tagged and explained. Boundary
 * entries are built from the field's schema limits and its `maxlength`.
 */
export const CORPUS: readonly CorpusEntry[] = [
  // Empty and blank.
  {
    tag: 'empty',
    groups: ['text', 'email', 'url', 'tel', 'date'],
    input: '',
    about: 'Nothing entered at all.',
  },
  {
    tag: 'spaces',
    groups: TEXT,
    input: '   ',
    entry: 'insert',
    suspect: 'blank',
    about: 'Only spaces: passes `.min(1)` unless the schema trims.',
  },
  {
    tag: 'zero-width',
    groups: TEXT,
    input: '​',
    entry: 'insert',
    suspect: 'blank',
    about: 'A zero-width space: invisible, and one character long.',
  },
  {
    tag: 'nbsp',
    groups: TEXT,
    input: '  ',
    entry: 'insert',
    suspect: 'blank',
    about: 'Non-breaking spaces, which some trims miss.',
  },
  {
    tag: 'tab',
    groups: TEXT,
    input: '\t',
    entry: 'insert',
    suspect: 'blank',
    about: 'A tab inserted as text.',
  },
  {
    tag: 'padded',
    groups: ['text', 'email', 'url', 'tel'],
    input: (f) =>
      ({
        email: '  ann@example.com  ',
        url: '  https://kiln.club  ',
        tel: '  601-555-0100  ',
      })[f.group as 'email' | 'url' | 'tel'] ?? '  Ann Lee  ',
    about:
      'Leading and trailing spaces: does the payload match what the schema trims?',
  },
  {
    tag: 'newline-insert',
    groups: ['text'],
    input: 'Ann\nLee',
    entry: 'insert',
    about:
      'A line break inserted with the text: single-line inputs rewrite it without a word.',
  },

  // Unicode.
  {
    tag: 'zwj-family',
    groups: ['text'],
    input: FAMILY,
    about: 'One emoji that is seven code points and eleven UTF-16 units.',
  },
  {
    tag: 'flag',
    groups: ['text'],
    input: '🇺🇦',
    about: 'A flag: two regional-indicator code points.',
  },
  {
    tag: 'combining',
    groups: ['text'],
    input: 'Zoë Renée',
    about:
      'Decomposed accents: looks the same as precomposed, compares differently.',
  },
  {
    tag: 'rtl',
    groups: ['text'],
    input: 'مريم الحسن',
    about: 'Right-to-left text.',
  },
  {
    tag: 'bidi-override',
    groups: ['text'],
    input: 'Ann ‮gnp.exe',
    about: 'A right-to-left override, which reverses what follows on screen.',
  },
  {
    tag: 'homoglyph',
    groups: ['text', 'email'],
    input: (f) => (f.group === 'email' ? 'аnn@example.com' : 'Аnn Lee'),
    about: 'A Cyrillic А that looks like a Latin A.',
  },
  {
    tag: 'astral',
    groups: ['text'],
    input: '𝓐𝓷𝓷 🏺',
    about:
      'Characters outside the Basic Multilingual Plane, two UTF-16 units each.',
  },
  {
    tag: 'cjk',
    groups: ['text'],
    input: '山田 花子',
    about: 'CJK characters.',
  },
  {
    tag: 'markup',
    groups: ['text'],
    input: '<b>Ann</b><img src=x onerror=alert(1)>',
    about: 'HTML: harmless unless something renders it unescaped.',
  },
  {
    tag: 'quotes',
    groups: ['text'],
    input: `O'Brien "Annie"`,
    about: 'Quotes and an apostrophe, which naive escaping breaks.',
  },
  {
    tag: 'braces',
    groups: ['text'],
    input: '{Ann} [Lee]',
    about: 'Braces and brackets, which some typing helpers read as key names.',
  },
  {
    tag: 'long-10k',
    groups: ['text'],
    input: () => 'a'.repeat(10_000),
    entry: 'insert',
    about: 'Ten thousand characters.',
  },
  {
    tag: 'long-1m',
    groups: ['text'],
    input: () => 'a'.repeat(1_000_000),
    entry: 'insert',
    exact: true,
    about: 'A million characters.',
  },

  // Length boundaries, in UTF-16 units (what schemas and maxlength count) and in graphemes.
  {
    tag: 'min-length-1',
    groups: TEXT,
    input: (f) =>
      stringy(f) && minLength(f)! > 1 ? letters(minLength(f)! - 1) : undefined,
    exact: true,
    about: 'One character shorter than the schema minimum.',
  },
  {
    tag: 'min-length',
    groups: TEXT,
    input: (f) =>
      stringy(f) && minLength(f)! > 1 ? letters(minLength(f)!) : undefined,
    exact: true,
    about: 'Exactly the schema minimum.',
  },
  {
    tag: 'max-length',
    groups: TEXT,
    input: (f) =>
      stringy(f) && maxLength(f) ? letters(maxLength(f)!) : undefined,
    exact: true,
    about: 'Exactly the schema maximum.',
  },
  {
    tag: 'max-length+1',
    groups: TEXT,
    input: (f) =>
      stringy(f) && maxLength(f) ? letters(maxLength(f)! + 1) : undefined,
    exact: true,
    about: 'One character over the schema maximum.',
  },
  {
    tag: 'max-graphemes',
    groups: ['text'],
    input: (f) =>
      !maxLength(f)
        ? undefined
        : maxLength(f)! * 2 > LONGEST_BOUNDARY
          ? null
          : '🏺'.repeat(maxLength(f)!),
    exact: true,
    about:
      'As many emoji as the maximum allows characters: twice as many UTF-16 units.',
  },
  {
    tag: 'maxlength-overflow',
    groups: TEXT,
    input: (f) => (stringy(f) && attr(f) ? letters(attr(f)! + 4) : undefined),
    exact: true,
    about: "Longer than the input's maxlength, which cuts it without a word.",
  },
  {
    tag: 'maxlength-zwj',
    groups: ['text'],
    input: (f) => {
      if (!attr(f) || attr(f)! <= 3) return undefined;
      const start = letters(attr(f)! - 3);
      return start === null ? null : start + FAMILY;
    },
    entry: 'insert',
    exact: true,
    about:
      "A family emoji inserted across the input's maxlength, which cuts it mid-character.",
  },

  // Email.
  {
    tag: 'no-tld',
    groups: ['email'],
    input: 'ann@localhost',
    about: 'No top-level domain.',
  },
  {
    tag: 'idn',
    groups: ['email'],
    input: 'ann@exämple.com',
    about:
      'A Unicode domain: Chromium rewrites it to punycode, Firefox keeps it.',
  },
  {
    tag: 'plus',
    groups: ['email'],
    input: 'ann+kiln@example.com',
    about: 'Plus addressing, which strict patterns wrongly refuse.',
  },
  {
    tag: 'apostrophe',
    groups: ['email'],
    input: "o'brien@example.com",
    about: 'An apostrophe: valid, and common in names.',
  },
  {
    tag: 'quoted-local',
    groups: ['email'],
    input: '"ann lee"@example.com',
    about:
      'A quoted local part with a space: valid by RFC 5321, refused by most patterns.',
  },
  {
    tag: 'double-dot',
    groups: ['email'],
    input: 'ann..lee@example.com',
    about: 'Two dots in a row.',
  },
  {
    tag: 'trailing-dot',
    groups: ['email'],
    input: 'ann@example.com.',
    about: 'A trailing dot.',
  },
  {
    tag: 'no-at',
    groups: ['email'],
    input: 'ann.example.com',
    about: 'No @ at all.',
  },
  {
    tag: 'two-at',
    groups: ['email'],
    input: 'ann@@example.com',
    about: 'Two @ signs.',
  },
  {
    tag: 'uppercase',
    groups: ['email'],
    input: 'ANN@EXAMPLE.COM',
    about: 'Upper case.',
  },
  {
    tag: 'subdomain',
    groups: ['email'],
    input: 'ann@mail.example.co.uk',
    about: 'Several subdomains.',
  },
  {
    tag: 'long-local',
    groups: ['email'],
    input: `${'a'.repeat(65)}@example.com`,
    exact: true,
    about: 'A 65-character local part, one over the RFC limit.',
  },
  {
    tag: 'ip-domain',
    groups: ['email'],
    input: 'ann@[192.168.0.1]',
    about: 'An IP-literal domain.',
  },

  // URLs.
  {
    tag: 'scheme-javascript',
    groups: ['url'],
    input: 'javascript:alert(1)',
    suspect: 'script-url',
    about: 'A javascript: URL, which runs script when rendered as a link.',
  },
  {
    tag: 'scheme-javascript-case',
    groups: ['url'],
    input: 'JaVaScRiPt:alert(document.domain)',
    suspect: 'script-url',
    about: 'A javascript: URL in mixed case, which naive checks miss.',
  },
  {
    tag: 'scheme-data',
    groups: ['url'],
    input: 'data:text/html,<script>alert(1)</script>',
    suspect: 'script-url',
    about: 'A data: URL carrying HTML.',
  },
  {
    tag: 'no-scheme',
    groups: ['url'],
    input: 'kiln.club',
    about: 'A bare domain, as most people type a website.',
  },
  {
    tag: 'protocol-relative',
    groups: ['url'],
    input: '//kiln.club',
    about: 'A protocol-relative URL.',
  },
  {
    tag: 'space',
    groups: ['url'],
    input: 'https://kiln club.com',
    about: 'A space in the host.',
  },
  {
    tag: 'idn-url',
    groups: ['url'],
    input: 'https://exämple.com',
    about: 'A Unicode host.',
  },
  {
    tag: 'localhost',
    groups: ['url'],
    input: 'http://localhost:3000',
    about: 'A local address.',
  },
  {
    tag: 'ftp',
    groups: ['url'],
    input: 'ftp://kiln.club/file',
    about: 'Not http.',
  },
  {
    tag: 'mailto',
    groups: ['url'],
    input: 'mailto:ann@example.com',
    about: 'A mailto: URL.',
  },
  {
    tag: 'userinfo',
    groups: ['url'],
    input: 'https://user:pass@kiln.club',
    about: 'Credentials in the URL.',
  },

  // Numbers.
  {
    tag: 'empty-number',
    groups: ['number'],
    input: '',
    suspect: 'empty-number',
    about: 'Nothing entered: `z.coerce.number()` turns it into 0.',
  },
  {
    tag: 'blank-number',
    groups: ['number'],
    input: '   ',
    entry: 'insert',
    suspect: 'empty-number',
    about: 'Only spaces: `Number("   ")` is 0.',
  },
  {
    tag: 'locale-comma',
    groups: ['number'],
    input: '1,5',
    about:
      'A decimal comma, as most of Europe writes 1.5. Chromium drops the comma.',
  },
  {
    tag: 'thousands',
    groups: ['number'],
    input: '1,000',
    about: 'A thousands separator.',
  },
  {
    tag: 'exponent',
    groups: ['number'],
    input: '1e3',
    about: 'Scientific notation.',
  },
  {
    tag: 'negative-zero',
    groups: ['number'],
    input: '-0',
    about: 'Negative zero.',
  },
  {
    tag: 'negative',
    groups: ['number'],
    input: '-5',
    about: 'A negative number.',
  },
  {
    tag: 'leading-zeros',
    groups: ['number'],
    input: '007',
    about: 'Leading zeros.',
  },
  {
    tag: 'trailing-dot',
    groups: ['number'],
    input: '1.',
    about: 'A trailing decimal point.',
  },
  {
    tag: 'plus-sign',
    groups: ['number'],
    input: '+5',
    about: 'A leading plus sign.',
  },
  {
    tag: 'arabic-digits',
    groups: ['number'],
    input: '١٢',
    about:
      'Arabic-Indic digits: Firefox reads them as 12, Chromium drops them.',
  },
  {
    tag: 'hex',
    groups: ['number'],
    input: '0x10',
    suspect: 'hex-number',
    about: 'Hexadecimal: `Number("0x10")` is 16.',
  },
  {
    tag: 'infinity',
    groups: ['number'],
    input: 'Infinity',
    suspect: 'non-finite',
    about: '`Number("Infinity")` is Infinity.',
  },
  {
    tag: 'overflow',
    groups: ['number'],
    input: '1e309',
    suspect: 'non-finite',
    about: 'Too big for a double: parses as Infinity.',
  },
  {
    tag: 'nan',
    groups: ['number'],
    input: 'NaN',
    suspect: 'non-finite',
    about: 'The letters NaN.',
  },
  {
    tag: 'many-decimals',
    groups: ['number'],
    input: '2.123456789',
    about: 'More decimals than money has.',
  },
  {
    tag: 'unsafe-integer',
    groups: ['number'],
    input: '9007199254740993',
    about: 'Past Number.MAX_SAFE_INTEGER: parses to a different number.',
  },
  {
    tag: 'minimum-1',
    groups: ['number'],
    input: (f) =>
      f.limits.minimum !== undefined ? String(f.limits.minimum - 1) : undefined,
    exact: true,
    about: 'One below the schema minimum.',
  },
  {
    tag: 'minimum',
    groups: ['number'],
    input: (f) =>
      f.limits.minimum !== undefined ? String(f.limits.minimum) : undefined,
    exact: true,
    about: 'Exactly the schema minimum.',
  },
  {
    tag: 'maximum',
    groups: ['number'],
    input: (f) =>
      f.limits.maximum !== undefined ? String(f.limits.maximum) : undefined,
    exact: true,
    about: 'Exactly the schema maximum.',
  },
  {
    tag: 'maximum+1',
    groups: ['number'],
    input: (f) =>
      f.limits.maximum !== undefined ? String(f.limits.maximum + 1) : undefined,
    exact: true,
    about: 'One above the schema maximum.',
  },
  {
    tag: 'fraction',
    groups: ['number'],
    input: (f) => (f.limits.integer ? '1.5' : undefined),
    exact: true,
    about: 'A fraction in a whole-number field.',
  },

  // Dates.
  {
    tag: 'impossible-date',
    groups: ['date'],
    input: '2026-02-30',
    suspect: 'impossible-date',
    about: '30 February: `new Date()` rolls it over to 2 March.',
  },
  {
    tag: 'not-leap-year',
    groups: ['date'],
    input: '2025-02-29',
    suspect: 'impossible-date',
    about: '29 February in a year that has none.',
  },
  {
    tag: 'month-13',
    groups: ['date'],
    input: '2026-13-01',
    suspect: 'impossible-date',
    about: 'A thirteenth month.',
  },
  {
    tag: 'us-order',
    groups: ['date'],
    input: '03/04/2026',
    about: 'Slashes, read as 4 March in the US and 3 April elsewhere.',
  },
  {
    tag: 'year-zero',
    groups: ['date'],
    input: '0000-01-01',
    about: 'The year zero.',
  },
  {
    tag: 'far-future',
    groups: ['date'],
    input: '275760-09-13',
    about: 'The last day a JavaScript Date can hold.',
  },
  {
    tag: 'date-time',
    groups: ['date'],
    input: '2026-01-01T25:00',
    suspect: 'impossible-date',
    about: 'A date with an hour that does not exist.',
  },

  // Phone numbers.
  {
    tag: 'vanity',
    groups: ['tel'],
    input: '1-800-KILN-NOW',
    about: 'Letters in a phone number.',
  },
  {
    tag: 'international',
    groups: ['tel'],
    input: '+44 20 7946 0958',
    about: 'An international number with spaces.',
  },
  {
    tag: 'extension',
    groups: ['tel'],
    input: '601-555-0100 ext. 12',
    about: 'An extension.',
  },
];

/** A corpus entry resolved for one field: one case. */
export interface PlannedCase {
  id: string;
  field: string;
  tag: string;
  input: string;
  entry: FormFuzzEntry;
  suspect?: FormFuzzSuspect;
  exact: boolean;
  about: string;
}

/**
 * Every case the corpus has for one field, before seeding and budget. Ids of
 * boundary cases too long to build go into `omitted`.
 */
export function casesFor(
  name: string,
  field: CorpusField,
  omitted: string[] = [],
): PlannedCase[] {
  const cases: PlannedCase[] = [];
  for (const entry of CORPUS) {
    if (!entry.groups.includes(field.group)) continue;
    const input =
      typeof entry.input === 'function' ? entry.input(field) : entry.input;
    if (input === undefined) continue;
    if (input === null) {
      omitted.push(`${name}/${entry.tag}`);
      continue;
    }
    cases.push({
      id: `${name}/${entry.tag}`,
      field: name,
      tag: entry.tag,
      input,
      // Date inputs take a whole value; there is nothing to type into.
      entry: field.type === 'date' ? 'fill' : (entry.entry ?? 'type'),
      suspect: entry.suspect,
      exact: entry.exact === true || field.group === 'date',
      about: entry.about,
    });
  }
  return cases;
}
