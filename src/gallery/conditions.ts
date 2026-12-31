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
const IDENTITY_KEY = /^(key|uuid|guid)$|(^|_)id$|Id$|(^|[a-z\d_])ID$/;
/** Keys that hold a resource's URL. */
const URL_KEY = /^(href|url|src|to)$|(Url|Src|Href)$/;
/** Text that is shown, so made hostile and looked for: not an identity or a URL. */
const isShown = (key: string) => !IDENTITY_KEY.test(key) && !URL_KEY.test(key);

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
  const textual = TEXT_CONDITIONS.has(condition);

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
    let rows: unknown[] = base;
    if (condition === 'empty') rows = [];
    else if (condition === 'null-data') rows = withNulls(base);
    else if (condition === 'huge-data')
      rows = Array.from({ length: 500 }, (_, i) => cycleRow(base, i));
    else if (textual) {
      const r = rng(slot);
      rows = base.map((row) =>
        mapStrings(row, (text) => hostileText(condition, text, r)),
      );
    }
    props[slot] = rows;
    values[slot] = `${rows.length} row${rows.length === 1 ? '' : 's'}`;
    expect.push({
      slot,
      kind: 'data',
      // Rows with nothing to look for cannot be checked: [] makes them unreached.
      values: rows.length ? (visibleStrings(rows) ?? []) : null,
    });
  }

  // A condition on the slots applies only if it changed one: a cell that
  // renders what base does would be a pass that tested nothing. The others
  // change the container (`dir` alone can break a layout).
  const applies =
    condition === 'base' ||
    (!caseDef.skip.includes(condition) &&
      (CONTAINER_CONDITIONS.has(condition) ||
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

function isRows(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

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
  // A row that is a plain value counts as one field, with no name.
  const fields = (row: unknown): [string, unknown][] =>
    isRecord(row) ? Object.entries(row) : [['', row]];
  const canNull = (key: string, value: unknown) =>
    value !== null && value !== undefined && !IDENTITY_KEY.test(key);

  const places = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const row of base)
    for (const [key, value] of fields(row)) {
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

/** Row `index` of 500: the base rows over and over, with ids kept unique. */
function cycleRow(base: unknown[], index: number): unknown {
  const row = base[index % base.length];
  if (!isRecord(row)) return row;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = !IDENTITY_KEY.test(key)
      ? value
      : typeof value === 'number'
        ? value + index * 100_000
        : typeof value === 'string'
          ? `${value}-${index}`
          : value;
  }
  return out;
}

function mapStrings(row: unknown, fn: (text: string) => string): unknown {
  if (typeof row === 'string') return fn(row);
  if (!isRecord(row)) return row;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row))
    out[key] =
      typeof value === 'string' && value && isShown(key) ? fn(value) : value;
  return out;
}

/**
 * Up to 40 values from the rows that a component would show: strings and
 * finite numbers. Identity and URL fields are left out.
 */
function visibleStrings(rows: unknown[]): string[] | null {
  const out: string[] = [];
  const take = (value: unknown) => {
    if (typeof value === 'string' && value) out.push(value);
    else if (typeof value === 'number' && Number.isFinite(value))
      out.push(String(value));
  };
  for (const row of rows.slice(0, 20)) {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      for (const [key, value] of Object.entries(row))
        if (isShown(key)) take(value);
    } else take(row);
    if (out.length >= 40) break;
  }
  return out.length ? out : null;
}
