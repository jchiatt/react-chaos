import type { FormFuzzSuspect } from './corpus';
import type {
  FormFuzzCase,
  FormFuzzFinding,
  FormFuzzFindingKind,
  FormFuzzGroup,
  FormFuzzInputType,
  FormFuzzUi,
  FormFuzzVerdict,
} from './types';

/** Everything one case observed, ready to judge. */
export interface Observation {
  id: string;
  field: string;
  type: FormFuzzInputType;
  group: FormFuzzGroup;
  input: string;
  dom: string;
  /** The input's `maxlength`, if it has one. */
  maxlength?: number;
  /** The schema rejects this field when it is empty. */
  emptyRejected: boolean;
  suspect?: FormFuzzSuspect;
  /** Tags, suspect names and ids `allow` waives for this field. */
  allowed: readonly string[];
  tag: string;
  schema: { input: FormFuzzVerdict; dom: FormFuzzVerdict };
  ui: FormFuzzUi;
  /** Payload keys that differ from the contract, when the form submitted. */
  mismatches: PayloadMismatch[];
  /** A thrown error or an unmount, if the form crashed. */
  crash?: string;
  /** For a dropdown, checkbox or radio buttons left unset: what that looks like, such as `left unticked`. */
  unset?: string;
  /** Nothing of the field can carry `aria-invalid`, so its linked message has to do. */
  unmarkable?: boolean;
}

/**
 * One payload key that differs from the contract: a different value, a key
 * the form left out, or a key the contract does not have. A key whose value
 * is `undefined` counts as absent, as in JSON.
 */
export interface PayloadMismatch {
  key: string;
  sent: unknown;
  expected: unknown;
  /** `extra`: only the payload has it; `missing`: only the contract has it. */
  presence?: 'extra' | 'missing';
}

/** How one payload mismatch reads in a message. */
export function describeMismatch(m: PayloadMismatch): string {
  if (m.presence === 'extra') {
    return `the form submitted ${show(m.sent)} for "${m.key}", which the contract does not have`;
  }
  if (m.presence === 'missing') {
    return `the form left out "${m.key}", which the contract says is ${show(m.expected)}`;
  }
  return `the form submitted ${show(m.sent)} for "${m.key}", but the contract says ${show(m.expected)}`;
}

export type Judgement = Pick<
  FormFuzzCase,
  'rewrite' | 'findings' | 'waived' | 'outcome'
>;

/** Quotes a value for a message: strings in JSON quotes, dates as ISO days. */
export function show(value: unknown): string {
  if (typeof value === 'string') {
    // Cut by code point, so the cut never leaves half an emoji.
    const chars = Array.from(value);
    if (chars.length <= 40) return JSON.stringify(value);
    return `${JSON.stringify(`${chars.slice(0, 37).join('')}…`)} (${value.length} chars)`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? 'Invalid Date'
      : `Date(${value.toISOString().slice(0, 10)})`;
  }
  if (typeof value === 'number')
    return Object.is(value, -0) ? '-0' : String(value);
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Same value for a payload: numbers by value (NaN equals NaN), dates by time, the rest by JSON. */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return a === b || (Number.isNaN(a) && Number.isNaN(b));
  }
  if (a instanceof Date && b instanceof Date) {
    return (
      a.getTime() === b.getTime() ||
      (Number.isNaN(a.getTime()) && Number.isNaN(b.getTime()))
    );
  }
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Two verdicts mean the same: both refuse, or both accept the same value. */
function sameMeaning(a: FormFuzzVerdict, b: FormFuzzVerdict): boolean {
  if (a.ok !== b.ok) return false;
  return !a.ok || same(a.output, b.output);
}

interface Segmenter {
  segment(text: string): Iterable<{ index: number }>;
}
type SegmenterClass = new (
  locale: undefined,
  options: { granularity: 'grapheme' },
) => Segmenter;
let segmenter: Segmenter | undefined;

/** Whether cutting `text` at UTF-16 index `at` splits a character a reader sees as one. */
export function cutsGrapheme(text: string, at: number): boolean {
  if (at <= 0 || at >= text.length) return false;
  const Class = (Intl as unknown as { Segmenter?: SegmenterClass }).Segmenter;
  if (!Class) {
    // No Intl.Segmenter (Firefox before 125): surrogate pairs, joiners and combining marks.
    const before = text.charCodeAt(at - 1);
    return (
      (before >= 0xd800 && before <= 0xdbff) ||
      before === 0x200d ||
      /^[\u0300-\u036f\u200d\ufe0e\ufe0f\u{1f3fb}-\u{1f3ff}]/u.test(
        text.slice(at),
      )
    );
  }
  segmenter ??= new Class(undefined, { granularity: 'grapheme' });
  for (const { index } of segmenter.segment(text)) {
    if (index === at) return false;
    if (index > at) return true;
  }
  return true;
}

/** The host as the browser's URL parser writes it (punycode for Unicode domains). */
function asciiHost(host: string): string | undefined {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return undefined;
  }
}

/**
 * Whether the browser's rewrite is one every browser makes on purpose and
 * that keeps the meaning: line breaks removed or turned into spaces by a
 * single-line input, spaces trimmed from an email or URL input, and a
 * Unicode email domain written as punycode.
 */
export function benignRewrite(
  input: string,
  dom: string,
  type: FormFuzzInputType,
): boolean {
  return benignForms(input, type).has(dom);
}

/** Every value the browser's meaning-keeping clean-up could turn `input` into. */
function benignForms(input: string, type: FormFuzzInputType): Set<string> {
  const forms = new Set<string>();
  // A textarea keeps line breaks, and a password is a secret whose every
  // character matters: no rewrite of either keeps its meaning.
  if (type === 'textarea' || type === 'password') return forms;
  // Firefox reads Arabic-Indic and full-width digits as the digits they are.
  if (type === 'number') forms.add(asciiDigits(input));
  for (const form of [
    input.replace(/\r?\n/g, ' '),
    input.replace(/[\r\n]/g, ''),
  ]) {
    forms.add(form);
    if (type === 'email' || type === 'url') forms.add(form.trim());
  }
  if (type === 'email') {
    for (const form of [...forms]) {
      const at = form.lastIndexOf('@');
      const host = at >= 0 ? asciiHost(form.slice(at + 1)) : undefined;
      if (host) forms.add(`${form.slice(0, at + 1)}${host}`);
    }
  }
  return forms;
}

/** Arabic-Indic, Persian and full-width digits as ASCII digits. */
function asciiDigits(text: string): string {
  // Each range starts at a multiple of 16, so the low four bits are the digit.
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/g, (digit) =>
    String(digit.charCodeAt(0) & 0xf),
  );
}

const BLANK = /^[\s​-‍⁠﻿]*$/u;

/** Whether the schema accepting this value is the suspect accept the entry looks for. */
export function isSuspect(
  suspect: FormFuzzSuspect,
  verdict: FormFuzzVerdict,
  emptyRejected: boolean,
  dom: string,
): boolean {
  if (!verdict.ok) return false;
  const out = verdict.output;
  switch (suspect) {
    case 'blank':
      return emptyRejected && BLANK.test(dom);
    case 'empty-number':
      return typeof out === 'number' && BLANK.test(dom);
    case 'script-url':
      return (
        typeof out === 'string' && /^\s*(javascript|vbscript|data):/i.test(out)
      );
    case 'hex-number':
      return typeof out === 'number' && /^\s*0x/i.test(dom);
    case 'non-finite':
      return typeof out === 'number' && !Number.isFinite(out);
    case 'impossible-date':
      // The browser's date input refuses these, leaving it empty.
      return dom !== '';
  }
}

/**
 * A crash's fingerprint for grouping and shrinking: its error name and
 * message, with the case's own input taken out so one bug is one cause.
 */
function crashPrint(crash: string, o: Observation): string {
  let print = crash.replace(/^threw /, '');
  for (const value of [o.input, o.dom]) {
    if (value.length > 1) print = print.split(value).join('…');
  }
  return print.length > 80 ? `${print.slice(0, 79)}…` : print;
}

const SUSPECT_TEXT: Record<FormFuzzSuspect, string> = {
  blank: 'a blank value in a field that refuses an empty one',
  'empty-number': 'a blank input as a number',
  'script-url': 'a URL that runs script',
  'hex-number': 'hexadecimal as a number',
  'non-finite': 'a number that is not finite',
  'impossible-date': 'a date that does not exist',
};

/**
 * Judges one case: the three verdicts (schema, form, payload) and what the
 * browser did to the input on the way in. Each finding names its cause, so
 * one bug that many inputs hit (a too-short `maxlength`) counts once.
 */
export function classify(o: Observation): Judgement {
  const findings: FormFuzzFinding[] = [];
  const waived: FormFuzzFinding[] = [];
  const add = (kind: FormFuzzFindingKind, cause: string, message: string) =>
    findings.push({
      kind,
      cause: `${o.field}: ${cause}`,
      case: o.id,
      field: o.field,
      message,
      input: o.input,
    });

  if (o.crash) {
    add(
      'crash',
      `the form crashes (${crashPrint(o.crash, o)})`,
      `the form ${o.crash}`,
    );
    return { rewrite: 'none', findings, waived, outcome: 'finding' };
  }

  const { ui } = o;
  const domVerdict = o.schema.dom;

  // 1. What the browser did to the input.
  let rewrite: FormFuzzCase['rewrite'] = 'none';
  if (o.dom !== o.input) {
    // maxlength cuts what is left after the browser's own clean-up, such as a pasted line break.
    const cut =
      o.maxlength !== undefined && o.dom.length === o.maxlength
        ? [o.input, ...benignForms(o.input, o.type)].find((form) =>
            form.startsWith(o.dom),
          )
        : undefined;
    if (cut !== undefined) {
      rewrite = 'truncated';
      if (cutsGrapheme(cut, o.dom.length)) {
        add(
          'silent-rewrite',
          `maxlength=${o.maxlength} splits characters`,
          `maxlength=${o.maxlength} cut ${show(o.input)} to ${show(o.dom)}, splitting a character in half` +
            (domVerdict.ok ? ', and the schema accepts the broken text' : ''),
        );
      } else if (o.schema.input.ok) {
        add(
          'silent-rewrite',
          `maxlength=${o.maxlength} cuts text the schema allows`,
          `maxlength=${o.maxlength} cut ${show(o.input)} to ${show(o.dom)} without a word, though the schema accepts all ${o.input.length} characters`,
        );
      }
    } else if (benignRewrite(o.input, o.dom, o.type)) {
      rewrite = 'benign';
    } else if (sameMeaning(o.schema.input, domVerdict)) {
      rewrite = 'same';
    } else {
      rewrite = 'changed';
      if (!ui.invalid || ui.submitted) {
        const before = o.schema.input.ok
          ? `parses as ${show(o.schema.input.output)}`
          : 'is refused by the schema';
        const after = domVerdict.ok
          ? `parses as ${show(domVerdict.output)}`
          : 'is refused by the schema';
        add(
          'silent-rewrite',
          `the ${o.type} input rewrites what it cannot read`,
          `the ${o.type} input turned ${show(o.input)} into ${show(o.dom)}: as typed it ${before}, as held it ${after}, and the form said nothing`,
        );
      }
    }
  }

  // 2. The form against the schema.
  const marked = ui.ariaInvalid || o.unmarkable;
  const held = o.unset ? `"${o.field}" ${o.unset}` : show(o.dom);
  if (!domVerdict.ok) {
    const why = domVerdict.issues[0] ?? 'invalid';
    if (ui.submitted) {
      add(
        'ui-accepts-invalid',
        'the form submits values the schema refuses',
        `the schema refuses ${held} ("${why}"), but the form submitted it`,
      );
    } else if (o.unset && ui.disabled) {
      // A button that waits for a choice nobody has made is no error yet.
    } else if (!ui.ariaInvalid && !ui.nativeInvalid && !ui.message) {
      add(
        'unannounced-error',
        'the form refuses without saying why',
        ui.disabled
          ? `the form disabled its submit button for ${held} without any message or aria-invalid`
          : `the form blocked ${held} without any message or aria-invalid`,
      );
    } else if (!ui.nativeInvalid && !(marked && ui.announced)) {
      const missing = [
        !marked && 'aria-invalid="true" on the field',
        !ui.announced &&
          (ui.message
            ? `a link from the field to "${ui.message}" (aria-describedby or aria-errormessage)`
            : 'any error text'),
      ].filter(Boolean);
      add(
        'unannounced-error',
        'its error is not announced',
        `the form refused ${held}, but a screen reader would not hear why: missing ${missing.join(' and ')}`,
      );
    }
  } else {
    if (!ui.submitted || ui.ariaInvalid) {
      // An explicit invalid mark is a refusal even when the submit went through.
      const how = !ui.submitted
        ? ui.message
          ? `showed "${ui.message}"`
          : ui.ariaInvalid
            ? 'marked the field aria-invalid'
            : ui.nativeInvalid
              ? "failed the browser's own validation"
              : ui.disabled
                ? 'kept its submit button disabled'
                : 'did not submit'
        : `submitted it but marked the field aria-invalid` +
          (ui.message ? `, saying "${ui.message}"` : '');
      add(
        'ui-rejects-valid',
        'the form refuses values the schema accepts',
        `the schema accepts ${held} as ${show(domVerdict.output)}, but the form ${how}`,
      );
    }
    if (ui.submitted && o.mismatches.length) {
      const keys = o.mismatches.map((m) => m.key);
      add(
        'payload-mismatch',
        keys.length === 1 && keys[0] === o.field
          ? "the payload differs from the schema's value"
          : `editing it changes ${keys.map((k) => `"${k}"`).join(', ')} in the payload`,
        o.mismatches.map(describeMismatch).join('; '),
      );
    }
    if (o.suspect && isSuspect(o.suspect, domVerdict, o.emptyRejected, o.dom)) {
      const finding: FormFuzzFinding = {
        kind: 'suspect-accept',
        cause: `${o.field}: the schema accepts ${SUSPECT_TEXT[o.suspect]}`,
        case: o.id,
        field: o.field,
        message: `the schema accepts ${SUSPECT_TEXT[o.suspect]}: ${show(o.dom)} parses as ${show(domVerdict.output)}`,
        input: o.input,
      };
      const allowed = [o.tag, o.suspect, o.id].some((key) =>
        o.allowed.includes(key),
      );
      (allowed ? waived : findings).push(finding);
    }
  }

  const outcome = findings.length
    ? 'finding'
    : waived.length
      ? 'waived'
      : 'pass';
  return { rewrite, findings, waived, outcome };
}
