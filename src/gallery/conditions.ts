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
  { id: 'null-data', label: 'null data', description: 'Half the fields of every row are null.' },
  { id: 'huge-data', label: '500 rows', description: '500 rows in every data slot.' },
  { id: 'img-404', label: 'image 404', description: 'Every image fails to load.' },
  { id: 'narrow', label: 'narrow', description: 'The container at half width, at most 320 px.' },
  {
    id: 'font-200',
    label: 'font 200%',
    description: 'The container’s font size doubled, like browser text zoom.',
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

/** Keys of a row that are identifiers, not shown text: kept unique, never made hostile. */
/** Keys that identify a row: kept unique when rows repeat, kept when others are nulled. */
const IDENTITY_KEY = /^(id|key|uuid|guid|_id)$|Id$/;
/** Keys that are not shown text: identities and resource URLs. Never made hostile. */
const ID_KEY =
  /^(id|key|uuid|guid|_id)$|Id$|^(href|url|src|to)$|(Url|Src|Href)$/;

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
  const hasText = caseDef.text.length > 0;
  const hasData = caseDef.data.some((slot) => isRows(caseDef.base[slot]));
  // Text conditions reach rows only through their string fields.
  const hasRowText = caseDef.data.some((slot) => {
    const rows = caseDef.base[slot];
    return isRows(rows) && visibleStrings(rows, false) !== null;
  });
  const textual = TEXT_CONDITIONS.has(condition);

  let applies = !caseDef.skip.includes(condition);
  if (
    condition === 'base' ||
    condition === 'narrow' ||
    condition === 'font-200'
  ) {
    // Always meaningful.
  } else if (condition === 'rtl') {
    // `dir` alone can break a layout, so rtl applies with no slots too.
  } else if (textual) applies &&= hasText || hasRowText;
  else if (condition === 'empty')
    applies &&= hasText || caseDef.images.length > 0 || caseDef.data.length > 0;
  else if (condition === 'null-data' || condition === 'huge-data')
    applies &&= hasData;
  else if (condition === 'img-404') applies &&= caseDef.images.length > 0;
  if (condition === 'base') applies = true;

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
    else if (condition === 'null-data') rows = base.map(halfNull);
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

/** Nulls every other field, alternating by row, so each field is null in half the rows. */
function halfNull(row: unknown, index: number): unknown {
  if (row === null || typeof row !== 'object' || Array.isArray(row))
    return index % 2 === 0 ? null : row;
  const out: Record<string, unknown> = {};
  Object.entries(row).forEach(([key, value], j) => {
    out[key] = IDENTITY_KEY.test(key) || (index + j) % 2 === 1 ? value : null;
  });
  return out;
}

/** Row `index` of 500: the base rows over and over, with ids kept unique. */
function cycleRow(base: unknown[], index: number): unknown {
  const row = base[index % base.length];
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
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
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row))
    out[key] =
      typeof value === 'string' && value && !ID_KEY.test(key)
        ? fn(value)
        : value;
  return out;
}

/**
 * Up to 40 values from the rows that a component would show: strings, and
 * finite numbers when `numbers` is true. Identity and URL fields are left out.
 */
function visibleStrings(rows: unknown[], numbers = true): string[] | null {
  const out: string[] = [];
  const take = (value: unknown) => {
    if (typeof value === 'string' && value) out.push(value);
    else if (numbers && typeof value === 'number' && Number.isFinite(value))
      out.push(String(value));
  };
  for (const row of rows.slice(0, 20)) {
    if (row && typeof row === 'object' && !Array.isArray(row)) {
      for (const [key, value] of Object.entries(row))
        if (!ID_KEY.test(key)) take(value);
    } else take(row);
    if (out.length >= 40) break;
  }
  return out.length ? out : null;
}
