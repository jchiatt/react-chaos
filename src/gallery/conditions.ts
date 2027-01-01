import {
  BROKEN_IMAGE,
  longText,
  pseudoLocalize,
  rtlText,
  unbreakable,
  withEmoji,
} from './corpus';
import { random, type Random } from './random';
import type { ConditionId, GalleryCase } from './types';

export interface ConditionInfo {
  id: ConditionId;
  label: string;
  description: string;
}

/** Every condition, in the gallery's column order. */
export const CONDITIONS: readonly ConditionInfo[] = [
  { id: 'base', label: 'base', description: 'The case’s own props.' },
  {
    id: 'long-text',
    label: 'long text',
    description: 'Each text slot at least 3× longer: real translations and names.',
  },
  {
    id: 'unbreakable',
    label: 'unbreakable',
    description: 'A compound word, an email or a hash, with nowhere to break.',
  },
  {
    id: 'pseudo',
    label: 'pseudo-locale',
    description: 'Accented, vowels doubled, bracketed: about 40% longer.',
  },
  { id: 'emoji', label: 'emoji', description: 'ZWJ families, skin tones and flags.' },
  { id: 'rtl', label: 'rtl', description: 'Arabic and Hebrew text in a dir="rtl" container.' },
  { id: 'empty', label: 'empty', description: 'Empty text, no rows, no image.' },
  { id: 'null-data', label: 'null data', description: 'Every field is null in some row; ids are kept.' },
  { id: 'huge-data', label: '500 rows', description: '500 rows in every data slot.' },
  { id: 'img-404', label: 'image 404', description: 'Every image fails to load.' },
  { id: 'narrow', label: 'narrow', description: 'The container at half width, at most 320 px.' },
  {
    id: 'font-200',
    label: 'font 200%',
    description: 'Text twice the size, as for a reader who set a larger font.',
  },
] as const; // prettier-ignore

export const CONDITION_IDS: readonly ConditionId[] = CONDITIONS.map(
  (c) => c.id,
);

/** How one case renders under one condition. */
export interface CellPlan {
  case: GalleryCase;
  condition: ConditionId;
  /** False when the condition changes nothing for this case. */
  applies: boolean;
  props: Record<string, unknown>;
  /** The value each text and image slot got; data slots are summarized. */
  values: Record<string, string>;
  /** Strings that must reach the screen for each slot, or `null` when there is nothing to look for. */
  expect: {
    slot: string;
    kind: 'text' | 'image' | 'data';
    values: string[] | null;
    /**
     * Dates and `keep` fields of rows that hold nothing else to look for. One
     * on the screen shows that the rows are there. None proves nothing, since
     * a component may write them in another way.
     */
    spare?: string[];
  }[];
  width: number;
  dir: 'rtl' | undefined;
  fontScale: number;
}

const TEXT_CONDITIONS = new Set<ConditionId>([
  'long-text',
  'unbreakable',
  'pseudo',
  'emoji',
  'rtl',
]);

/** Conditions that change the container, whatever the case's slots hold. */
const CONTAINER_CONDITIONS = new Set<ConditionId>([
  'rtl',
  'narrow',
  'font-200',
]);

/** Keys that identify a row: kept unique when rows repeat, kept when others are nulled. */
const ID_KEY = /^(key|uuid|guid)$|(^|_)id$|Id$|(^|[a-z\d_])ID$/;
/** More of them, since 2.4. Apart, because a seed still draws a string for these (see mapStrings). */
const UID_KEY = /(^|_)(uu?|gu)id$|(Uid|Uuid|Guid)$|(^|[a-z\d_])(UU?|GU)ID$/;
const isIdentity = (key: string) => ID_KEY.test(key) || UID_KEY.test(key);
/** Keys that hold a resource's URL. */
const URL_KEY = /^(href|url|src|to)$|(Url|Src|Href)$/;
const isShown = (key: string) => !isIdentity(key) && !URL_KEY.test(key);

const DAY = String.raw`\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`;
const TIME = String.raw`(?:[01]\d|2[0-4]):[0-5]\d(?::[0-6]\d(?:[.,]\d+)?)?`;
const ZONE = String.raw` ?(?:Z|UTC|GMT|[+-]\d\d(?::?\d\d)?)`;
/**
 * A date, a time or both, and nothing else, as a program writes them. Code
 * parses these, so other text there is no text that it could get. How people
 * write a date (31/12/2026, Dec 31) is text: it cannot be told from a title.
 */
const MACHINE_DATE = new RegExp(
  `^(?:${[
    // ISO 8601, JSON and SQL: 2026-12-31T10:00:00.000Z, 2026-12-31 10:00:00+00
    String.raw`${DAY}(?:[T ]${TIME}(?:${ZONE}(?:\[[\w/+-]+\])?)?)?`,
    String.raw`\d{8}T\d{6}Z?`,
    // <input type="time">, "month" and "week": 10:00, 2026-12, 2026-W53
    `${TIME}(?:${ZONE})?`,
    String.raw`[12]\d{3}-(?:0[1-9]|1[0-2]|W[0-5]\d)`,
    // toUTCString, HTTP and RSS: Thu, 31 Dec 2026 10:00:00 GMT
    String.raw`[a-z]{3}, \d\d [a-z]{3} \d{4} ${TIME}${ZONE}`,
    // String(date): Thu Dec 31 2026 10:00:00 GMT+0100 (Central European Standard Time)
    String.raw`[a-z]{3} [a-z]{3} \d\d \d{4} ${TIME} GMT[+-]\d{4}(?: \([^()]+\))?`,
  ].join('|')})$`,
  'i',
);

/** Whether a field of a row holds text to make hostile, going by its name and value. */
const isText = (key: string, value: unknown): value is string =>
  typeof value === 'string' &&
  value !== '' &&
  isShown(key) &&
  !MACHINE_DATE.test(value);

/** Each field in the rows of a case, and whether text conditions replace it if `keep` does not name it. */
export function rowFields(caseDef: GalleryCase): Map<string, boolean> {
  const fields = new Map<string, boolean>();
  for (const slot of caseDef.data) {
    const rows = caseDef.base[slot];
    if (!isRows(rows)) continue;
    for (const row of rows)
      if (isRecord(row))
        for (const [key, value] of Object.entries(row))
          fields.set(key, fields.get(key) || isText(key, value));
  }
  return fields;
}

/** Whether a condition replaces text. */
export const isTextual = (condition: ConditionId) =>
  TEXT_CONDITIONS.has(condition);

/** Plans one cell: which props it renders with and what the container looks like. */
export function planCell(
  caseDef: GalleryCase,
  condition: ConditionId,
  seed: string,
): CellPlan {
  const props: Record<string, unknown> = { ...caseDef.base };
  const values: Record<string, string> = {};
  const expect: CellPlan['expect'] = [];
  const rng = (slot: string) => random(seed, caseDef.id, condition, slot);
  const textual = isTextual(condition);

  for (const slot of caseDef.text) {
    const base = caseDef.base[slot];
    const text = typeof base === 'string' ? base : '';
    const value =
      condition === 'empty'
        ? ''
        : textual
          ? hostileText(condition, text, rng(slot))
          : text;
    props[slot] = value;
    values[slot] = value;
    expect.push({ slot, kind: 'text', values: value ? [value] : null });
  }
  for (const slot of caseDef.images) {
    const base = caseDef.base[slot];
    let value = typeof base === 'string' ? base : undefined;
    if (condition === 'img-404') value = BROKEN_IMAGE;
    if (condition === 'empty') value = undefined;
    props[slot] = value;
    values[slot] = value ?? '(none)';
    expect.push({ slot, kind: 'image', values: value ? [value] : null });
  }
  for (const slot of caseDef.data) {
    const base = caseDef.base[slot];
    if (!isRows(base)) {
      expect.push({ slot, kind: 'data', values: null });
      continue;
    }
    // A name in `keep` counts only if some row has text in that field. On any
    // other field it changes nothing.
    const keep = (caseDef.keep ?? []).filter((name) =>
      base.some((row) => isRecord(row) && isText(name, row[name])),
    );
    let rows: unknown[] = base;
    if (condition === 'empty') rows = [];
    else if (condition === 'null-data') rows = withNulls(base);
    else if (condition === 'huge-data') rows = manyRows(base);
    else if (textual) {
      const r = rng(slot);
      rows = base.map((row) =>
        mapStrings(row, keep, (text) => hostileText(condition, text, r)),
      );
    }
    const { visible, spare } = visibleStrings(rows, keep);
    props[slot] = rows;
    values[slot] = `${rows.length} row${rows.length === 1 ? '' : 's'}`;
    expect.push({
      slot,
      kind: 'data',
      // Rows with nothing to look for cannot be checked: [] makes them unreached.
      values: rows.length ? visible : null,
      spare,
    });
  }

  // A condition on the slots applies only if it changed one: a cell that
  // renders what base does would be a pass that tested nothing. The others
  // change the container (`dir` alone can break a layout). 500 rows are what
  // huge-data tests, also when the case has them already.
  const applies =
    condition === 'base' ||
    (!caseDef.skip.includes(condition) &&
      (CONTAINER_CONDITIONS.has(condition) ||
        (condition === 'huge-data' &&
          caseDef.data.some((slot) => isRows(caseDef.base[slot]))) ||
        [...caseDef.text, ...caseDef.images, ...caseDef.data].some(
          (slot) => !sameValue(props[slot], caseDef.base[slot]),
        )));
  const width =
    condition === 'narrow'
      ? Math.min(320, Math.round(caseDef.width / 2))
      : caseDef.width;
  return {
    case: caseDef,
    condition,
    applies,
    props,
    values,
    expect,
    width,
    dir: condition === 'rtl' ? 'rtl' : undefined,
    fontScale: condition === 'font-200' ? 2 : 1,
  };
}

function hostileText(
  condition: ConditionId,
  base: string,
  rng: Random,
): string {
  switch (condition) {
    case 'long-text':
      return longText(base, rng);
    case 'unbreakable':
      return unbreakable(rng);
    case 'pseudo':
      return pseudoLocalize(base);
    case 'emoji':
      return withEmoji(base, rng);
    case 'rtl':
      return rtlText(base, rng);
    default:
      return base;
  }
}

export function isRows(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A row's fields and their names. A row that is a plain value is one field, with no name. */
export const fieldsOf = (row: unknown): [string, unknown][] =>
  isRecord(row) ? Object.entries(row) : [['', row]];

/** Whether a slot holds what it did: the same value, or rows with the same fields. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  return (
    a.length === b.length &&
    a.every((row, i) => {
      const other: unknown = b[i];
      return isRecord(row) && isRecord(other)
        ? Object.keys(row).every((key) => Object.is(row[key], other[key]))
        : Object.is(row, other);
    })
  );
}

/**
 * The rows with each field null in every other row that has a value for it,
 * or in the only one that does. Ids are kept, and no row is added: a copy
 * would need an id made up for it, and a component that shows one row would
 * never show the copy. So a single row keeps its ids and nothing else.
 */
function withNulls(base: unknown[]): unknown[] {
  const canNull = (key: string, value: unknown) =>
    value !== null && value !== undefined && !isIdentity(key);

  const places = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const row of base)
    for (const [key, value] of fieldsOf(row)) {
      if (!places.has(key)) places.set(key, places.size);
      if (canNull(key, value)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }

  const seen = new Map<string, number>();
  const next = (key: string, value: unknown) => {
    if (!canNull(key, value)) return value;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    return counts.get(key) === 1 || (nth + places.get(key)!) % 2 === 0
      ? null
      : value;
  };
  return base.map((row) => {
    if (!isRecord(row)) return next('', row);
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) out[key] = next(key, value);
    return out;
  });
}

/** The sample rows as they are, then copies of them up to 500, each with ids of its own. */
function manyRows(base: unknown[]): unknown[] {
  const rows = base.slice(0, 500);
  // As text, because React compares keys so: 1 and '1' are the same key.
  const taken = new Map<string, Set<string>>();
  const idsOf = (row: Record<string, unknown>) =>
    Object.entries(row).filter(
      (field): field is [string, string | number | bigint] =>
        isIdentity(field[0]) &&
        /^(string|number|bigint)$/.test(typeof field[1]),
    );
  for (const row of rows)
    if (isRecord(row))
      for (const [key, id] of idsOf(row))
        taken.set(key, (taken.get(key) ?? new Set()).add(String(id)));

  for (let index = rows.length; index < 500; index++) {
    const row = base[index % base.length];
    if (!isRecord(row)) {
      rows.push(row);
      continue;
    }
    const copy = { ...row };
    for (const [key, sample] of idsOf(row)) {
      const ids = taken.get(key)!;
      let id = sample;
      // At most 499 are taken, and 500 numbers in a row give 500 ids.
      for (let n = index; n < index + 500 && ids.has(String(id)); n++)
        id = nthId(sample, n);
      ids.add(String(id));
      copy[key] = id;
    }
    rows.push(copy);
  }
  return rows;
}

/**
 * The `n`th id after a sample one, in a form that the component could really
 * get. The end of a string counts up:
 *
 * - A token of 12 or more hex digits, or one with a letter after a digit,
 *   keeps its length and its alphabet: a UUID (with its version and variant),
 *   an ObjectId, a ULID, most random ids.
 * - Any other number at the end may grow: `usr_42`, `usr_43`, … `usr_100`.
 * - A string with neither gets the number behind it: `mug-7`.
 *
 * A safe integer stays safe, as a number and as a string of digits.
 */
function nthId(
  id: string | number | bigint,
  n: number,
): string | number | bigint {
  if (typeof id === 'bigint') return id + BigInt(n * 100_000);
  if (typeof id === 'number') {
    const next = id + n * 100_000;
    return Number.isSafeInteger(id) && !Number.isSafeInteger(next)
      ? id - n * 100_000
      : next;
  }

  if (
    /^\d+$/.test(id) &&
    Number.isSafeInteger(Number(id)) &&
    !Number.isSafeInteger(Number(id) + n)
  )
    return String(Number(id) - n).padStart(id.length, '0');

  const token = /[\da-z]*$/i.exec(id)![0];
  const room = [...token].reduce((all, c) => all * wheelOf(c).length, 1);
  if (/[\da-f]{12}$/i.test(token) || (/\d[a-z]/i.test(token) && room >= 500))
    return id.slice(0, id.length - token.length) + countUp(token, n).text;

  const number = /\d*$/.exec(id)![0];
  if (!number) return `${id}-${n}`;
  const { text, carry } = countUp(number, n);
  return id.slice(0, -number.length) + (carry || '') + text;
}

/**
 * Characters that can take each other's place in nearly every alphabet for
 * ids: a to f stay hexadecimal, and i, l, o and u stay as they are, since a
 * ULID has none.
 */
const WHEELS = [
  '0123456789',
  'abcdef',
  'ABCDEF',
  'ghjkmnpqrstvwxyz',
  'GHJKMNPQRSTVWXYZ',
];
const wheelOf = (char: string) =>
  WHEELS.find((wheel) => wheel.includes(char)) ?? char;

/** Adds `n` to a token as an odometer does. What no longer fits is the `carry`. */
function countUp(token: string, n: number): { text: string; carry: number } {
  let text = '';
  let carry = n;
  for (const char of [...token].reverse()) {
    const wheel = wheelOf(char);
    const at = wheel.indexOf(char) + carry;
    text = wheel[at % wheel.length] + text;
    carry = Math.floor(at / wheel.length);
  }
  return { text, carry };
}

function mapStrings(
  row: unknown,
  keep: readonly string[],
  fn: (text: string) => string,
): unknown {
  // Each string is drawn, also for what is kept, so that a seed gives the rest
  // the strings it always gave them, with `keep` or without.
  if (typeof row === 'string') {
    const hostile = fn(row);
    return MACHINE_DATE.test(row) ? row : hostile;
  }
  if (!isRecord(row)) return row;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value;
    if (typeof value !== 'string' || !value) continue;
    if (ID_KEY.test(key) || URL_KEY.test(key)) continue;
    const hostile = fn(value);
    if (isText(key, value) && !keep.includes(key)) out[key] = hostile;
  }
  return out;
}

/**
 * Up to 40 values from the rows that a component would show, strings and
 * finite numbers, without ids and addresses. Dates and `keep` fields are
 * `spare`: a component often shows something else for them.
 */
function visibleStrings(rows: unknown[], keep: readonly string[]) {
  const visible: string[] = [];
  const spare: string[] = [];
  for (const row of rows.slice(0, 20)) {
    for (const [key, value] of fieldsOf(row)) {
      if (!isShown(key)) continue;
      const kept = keep.includes(key);
      if (typeof value === 'string' && value)
        (kept || !isText(key, value) ? spare : visible).push(value);
      else if (typeof value === 'number' && Number.isFinite(value))
        (kept ? spare : visible).push(String(value));
    }
    if (visible.length >= 40) break;
  }
  return { visible, spare };
}
