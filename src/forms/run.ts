import { hash } from '../shouldFail';
import {
  classify,
  describeMismatch,
  same,
  show,
  type PayloadMismatch,
} from './classify';
import { casesFor, LONGEST_BOUNDARY, type PlannedCase } from './corpus';
import {
  findElement,
  groupFor,
  inputType,
  limitsFor,
  readSchemaShape,
  type SchemaField,
} from './fields';
import { shrinkInput } from './shrink';
import type { StandardIssue } from './standard';
import type {
  FormFuzzCase,
  FormFuzzCause,
  FormFuzzField,
  FormFuzzFinding,
  FormFuzzGroup,
  FormFuzzInputType,
  FormFuzzOptions,
  FormFuzzReport,
  FormFuzzUi,
  FormFuzzVerdict,
} from './types';

const ATTRIBUTE = 'data-form-fuzz';

interface Reached {
  name: string;
  type: FormFuzzInputType;
  group: FormFuzzGroup;
  maxlength?: number;
  selector?: string;
  emptyRejected: boolean;
}

/** What the form showed at the baseline, to tell new error text from old. */
interface Baseline {
  lines: Set<string>;
  linked: Map<string, Set<string>>;
  /** Text that appears after a valid submit, such as "Thanks!". */
  success: Set<string>;
}

class Problem extends Error {}

function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split(
    '\n',
  )[0]!;
}

let runs = 0;

/** One run's stake in the shared submit guard. */
interface GuardedRun {
  /** Whether a form belongs to this run (it holds the run's tags). */
  owns(form: HTMLFormElement): boolean;
  /** Native submissions from this run's forms, which the guard blocked. */
  native: string[];
}

/**
 * The submit guard, shared by every run in the document: installed when the
 * first run starts and restored exactly once, when the last run ends, so
 * overlapping runs never restore each other's stubs.
 */
const guard = {
  runs: new Set<GuardedRun>(),
  release: undefined as (() => void) | undefined,
};

function joinGuard(run: GuardedRun): () => void {
  if (guard.runs.size === 0) guard.release = installGuard();
  guard.runs.add(run);
  return () => {
    if (!guard.runs.delete(run) || guard.runs.size > 0) return;
    guard.release?.();
    guard.release = undefined;
  };
}

function describeSubmit(
  form: HTMLFormElement,
  submitter?: HTMLElement | null,
): string {
  const method =
    submitter?.getAttribute('formmethod') ??
    form.getAttribute('method') ??
    'get';
  const action =
    submitter?.getAttribute('formaction') ??
    form.getAttribute('action') ??
    'the page itself';
  return `${method.toUpperCase()} to ${action}`;
}

/**
 * Keeps every native form submission on the page: a form with an `action`
 * must never POST or navigate because it was fuzzed. The app's own listeners
 * see the submit event as they always do, uncancelled, so React client
 * actions and handlers that check `defaultPrevented` work. A window listener
 * in the bubble phase, after React's root listener, then cancels whatever
 * nobody cancelled and records it. An app that stops propagation would skip
 * that listener, so stopping an uncancelled submit cancels it on the spot.
 * `form.submit()`, which fires no event, is stubbed.
 */
function installGuard(): () => void {
  const prevent = (event: Event) => Event.prototype.preventDefault.call(event);
  const state = new WeakMap<Event, { app: boolean; ours: boolean }>();
  const ownersOf = (form: HTMLFormElement) =>
    [...guard.runs].filter((run) => run.owns(form));

  const capture = (event: Event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const seen = { app: false, ours: false };
    state.set(event, seen);
    const define = (name: string, value: () => void) =>
      Object.defineProperty(event, name, { configurable: true, value });
    define('preventDefault', () => {
      seen.app = true;
      prevent(event);
    });
    for (const name of [
      'stopPropagation',
      'stopImmediatePropagation',
    ] as const) {
      const stop = Event.prototype[name];
      define(name, () => {
        stop.call(event);
        if (!event.defaultPrevented) {
          seen.ours = true;
          prevent(event);
        }
      });
    }
    const owners = ownersOf(form);
    const what = describeSubmit(form, (event as SubmitEvent).submitter);
    // After every listener has run: was it the app that cancelled?
    setTimeout(() => {
      if (seen.ours && !seen.app)
        for (const run of owners) run.native.push(what);
    });
  };
  const bubble = (event: Event) => {
    const seen = state.get(event);
    if (!seen) return;
    if (!event.defaultPrevented) {
      seen.ours = true;
      prevent(event);
    } else if (!seen.ours) {
      seen.app = true; // cancelled some other way, such as returnValue
    }
  };
  window.addEventListener('submit', capture, true);
  window.addEventListener('submit', bubble);

  const proto = HTMLFormElement.prototype;
  const submit = Object.getOwnPropertyDescriptor(proto, 'submit')!;
  Object.defineProperty(proto, 'submit', {
    configurable: true,
    writable: true,
    value(this: HTMLFormElement) {
      for (const run of ownersOf(this)) {
        run.native.push(`${describeSubmit(this)} through form.submit()`);
      }
    },
  });
  return () => {
    window.removeEventListener('submit', capture, true);
    window.removeEventListener('submit', bubble);
    Object.defineProperty(proto, 'submit', submit);
  };
}

function defaultSettle(): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        // Let a microtask-based submit handler finish too.
        void Promise.resolve().then(() => resolve());
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 100);
  });
}

/** The browser and its major version, such as `chromium 159`. */
export function browserName(): string {
  const ua = navigator.userAgent;
  const match = (pattern: RegExp) => pattern.exec(ua)?.[1];
  const firefox = match(/Firefox\/(\d+)/);
  if (firefox) return `firefox ${firefox}`;
  const edge = match(/Edg\/(\d+)/);
  if (edge) return `edge ${edge}`;
  const chrome = match(/Chrome\/(\d+)/);
  if (chrome) return `chromium ${chrome}`;
  const safari = match(/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari/);
  if (safari) return `webkit ${safari}`;
  return ua;
}

function issueKey(issue: StandardIssue): PropertyKey | undefined {
  const first = issue.path?.[0];
  return typeof first === 'object' && first !== null ? first.key : first;
}

function lines(root: Element | null | undefined): string[] {
  if (!root) return [];
  return (root as HTMLElement).innerText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function visible(el: Element): boolean {
  const check = (el as Element & { checkVisibility?: () => boolean })
    .checkVisibility;
  return check ? check.call(el) : el.getClientRects().length > 0;
}

/** Visible text of the elements an input points to with aria-describedby and aria-errormessage. */
function linkedLines(el: Element): Set<string> {
  const ids = [
    ...(el.getAttribute('aria-describedby') ?? '').split(/\s+/),
    ...(el.getAttribute('aria-errormessage') ?? '').split(/\s+/),
  ].filter(Boolean);
  const found = new Set<string>();
  for (const id of ids) {
    const target = el.ownerDocument.getElementById(id);
    if (target && visible(target))
      for (const line of lines(target)) found.add(line);
  }
  return found;
}

function liveLines(form: Element): Set<string> {
  const found = new Set<string>();
  for (const region of form.querySelectorAll(
    '[role="alert"], [role="status"], [aria-live]:not([aria-live="off"])',
  )) {
    if (visible(region)) for (const line of lines(region)) found.add(line);
  }
  return found;
}

/**
 * Types seeded hostile input into a real form, one field at a time, and
 * reports every case where the schema, the form and the submitted payload
 * disagree. Needs a real browser: in jsdom the browser behaviours it tests
 * (maxlength, number and email sanitising) are simulated or missing.
 */
export async function fuzzForm(
  options: FormFuzzOptions,
): Promise<FormFuzzReport> {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') {
    throw new Error(
      'react-chaos/forms: fuzzForm needs a browser (Vitest Browser Mode, or your app).',
    );
  }
  if (/jsdom|happy-?dom/i.test(navigator.userAgent)) {
    throw new Error(
      'react-chaos/forms: fuzzForm refuses to run in jsdom or happy-dom. They do not apply maxlength, number or email sanitising the way browsers do, so the report would describe a browser nobody uses. Run it in Vitest Browser Mode.',
    );
  }

  const run = String(++runs);
  const native: string[] = [];
  const leave = joinGuard({
    native,
    owns: (form) => form.querySelector(`[${ATTRIBUTE}^="${run}:"]`) !== null,
  });
  try {
    return await fuzz(options, run, native);
  } finally {
    leave();
    for (const el of document.querySelectorAll(`[${ATTRIBUTE}^="${run}:"]`)) {
      el.removeAttribute(ATTRIBUTE);
    }
  }
}

async function fuzz(
  options: FormFuzzOptions,
  run: string,
  nativeSubmits: string[],
): Promise<FormFuzzReport> {
  const { driver, seed, schema } = options;
  const settle = options.settle ?? defaultSettle;
  const ignore = new Set(options.ignore ?? []);
  const shrinkSteps =
    options.shrink === false
      ? 0
      : typeof options.shrink === 'number'
        ? options.shrink
        : 32;
  const problems: string[] = [];
  const notes: string[] = [];

  const shape = readSchemaShape(schema);
  if (shape.note) notes.push(shape.note);
  const schemaFields = new Map<string, SchemaField>(
    (shape.fields ?? []).map((field) => [field.name, field]),
  );
  const names = (
    shape.fields ? [...schemaFields.keys()] : Object.keys(options.valid)
  ).filter((name) => !ignore.has(name));

  const resolveForm = (): HTMLFormElement => {
    const form =
      typeof options.form === 'function' ? options.form() : options.form;
    if (!form || !form.isConnected)
      throw new Problem('The form is not on the page.');
    return form;
  };

  /** Resets the form and tags every reached field, so the driver can find it. */
  const prepare = async (): Promise<HTMLFormElement> => {
    await options.reset?.();
    await settle();
    const form = resolveForm();
    for (const field of reached) {
      const el = findElement(form, field.name, field.selector);
      if (!el)
        throw new Problem(
          `After reset, the form has no input for "${field.name}".`,
        );
      el.setAttribute(ATTRIBUTE, `${run}:${field.name}`);
    }
    submitButton(form).setAttribute(ATTRIBUTE, `${run}: submit`);
    return form;
  };

  const submitButton = (form: HTMLFormElement): HTMLElement => {
    const button = options.submit
      ? form.querySelector<HTMLElement>(options.submit)
      : form.querySelector<HTMLElement>(
          'button:not([type]), button[type="submit"], input[type="submit"]',
        );
    if (!button) {
      throw new Problem(
        'The form has no submit button; pass `submit` with a selector for it.',
      );
    }
    return button;
  };

  // Scoped to this run, so two forms fuzzed on one page never share a selector.
  const selector = (name: string) =>
    `[${ATTRIBUTE}="${`${run}:${name}`.replace(/["\\]/g, '\\$&')}"]`;
  const SUBMIT = selector(' submit');

  const element = (form: HTMLFormElement, field: Reached) =>
    form.querySelector<HTMLInputElement>(selector(field.name))!;

  /** Fills every reached field with its baseline value, and empties `clear`. */
  const fillBaseline = async (form: HTMLFormElement, clear?: string) => {
    const entries = reached.map(
      (field) =>
        [
          selector(field.name),
          field.name === clear ? '' : String(options.valid[field.name]),
        ] as const,
    );
    if (driver.fillAll) await driver.fillAll(entries);
    else for (const [target, text] of entries) await driver.fill(target, text);
    await settle();
    return form;
  };

  /** The schema's verdict on the form's values, with one field set to `value`. */
  const verdict = async (
    form: HTMLFormElement,
    name: string,
    value: string | undefined,
  ): Promise<
    FormFuzzVerdict & { value?: unknown; values: Record<string, unknown> }
  > => {
    const values: Record<string, unknown> = { ...options.valid };
    for (const field of reached)
      values[field.name] = element(form, field).value;
    if (value !== undefined) values[name] = value;
    const result = await schema['~standard'].validate(
      options.input ? options.input(values) : values,
    );
    if (!result.issues) {
      const parsed = result.value as Record<string, unknown> | undefined;
      return {
        ok: true,
        output: parsed?.[name],
        issues: [],
        value: parsed,
        values,
      };
    }
    // The whole form's verdict: an issue on the form itself, or one filed
    // under another field, still refuses it. Paths only say where.
    const named = result.issues
      .map(issueKey)
      .filter((key): key is string => typeof key === 'string');
    return {
      ok: false,
      issues: result.issues.map((issue) => issue.message),
      fields: [...new Set(named)],
      values,
    };
  };

  // Map the fields.
  const reached: Reached[] = [];
  const fields: FormFuzzField[] = [];
  const unreached: string[] = [];
  let form: HTMLFormElement;
  try {
    await options.reset?.();
    await settle();
    form = resolveForm();
  } catch (error) {
    return finish(
      [],
      error instanceof Problem ? [error.message] : [String(error)],
    );
  }
  for (const name of names) {
    const spec = schemaFields.get(name);
    const el = findElement(form, name, options.fields?.[name]);
    const field: FormFuzzField = {
      name,
      reached: false,
      limits: limitsFor(el, spec),
    };
    fields.push(field);
    if (!el) {
      field.reason = options.fields?.[name]
        ? `nothing in the form matches ${options.fields[name]}`
        : `the form has no input named "${name}"`;
      unreached.push(name);
      continue;
    }
    const type = inputType(el);
    if ('reason' in type) {
      field.reason = type.reason;
      // Component libraries put the name on a hidden input beside the one
      // that a person types into. A token has no such input.
      if ((el as HTMLInputElement).type === 'hidden') {
        const [key, item] = /^[a-z_$][\w$]*$/i.test(name)
          ? [name, `'${name}'`]
          : [JSON.stringify(name), JSON.stringify(name)];
        field.reason += `; name the input a person types into with fields: { ${key}: '<selector>' }, or leave this field out with ignore: [${item}] if nobody types into it`;
      }
      unreached.push(name);
      continue;
    }
    field.type = type.type;
    field.group = groupFor(type.type, el, spec);
    field.reached = true;
    if (typeof options.valid[name] !== 'string') {
      problems.push(
        `\`valid\` needs a string for "${name}", the text a person would enter; it has ${show(options.valid[name])}.`,
      );
    }
    reached.push({
      name,
      type: type.type,
      group: field.group,
      maxlength: field.limits.maxlengthAttribute,
      selector: options.fields?.[name],
      emptyRejected: false,
    });
  }
  if (!reached.length)
    problems.push('No field in the schema has an input form fuzz can drive.');

  // Plan the cases.
  const omitted: string[] = [];
  const planned = reached.flatMap((field) => {
    const f = fields.find((x) => x.name === field.name)!;
    return casesFor(
      field.name,
      { limits: f.limits, type: field.type, group: field.group },
      omitted,
    );
  });
  if (omitted.length) {
    notes.push(
      `Left out boundary cases longer than ${LONGEST_BOUNDARY.toLocaleString('en')} characters, the most form fuzz builds: ${omitted.join(', ')}.`,
    );
  }
  let plan = planned;
  if (options.only) {
    const known = new Set(planned.map((c) => c.id));
    for (const id of options.only) {
      if (!known.has(id)) {
        const field = id.split('/')[0];
        const ids = planned.filter((c) => c.field === field).map((c) => c.id);
        problems.push(
          `There is no case "${id}".` +
            (ids.length ? ` Cases for "${field}": ${ids.join(', ')}.` : ''),
        );
      }
    }
    plan = planned.filter((c) => options.only!.includes(c.id));
  }
  plan = plan
    .map((c) => ({ c, rank: hash(`${seed}\u0000${c.id}`) }))
    .sort((a, b) => a.rank - b.rank || (a.c.id < b.c.id ? -1 : 1))
    .map(({ c }) => c);
  if (options.budget !== undefined)
    plan = plan.slice(0, Math.max(0, options.budget));
  if (problems.length) return finish([], problems);

  // The baseline: every field valid, and the form must agree and submit.
  let baseline: Baseline;
  try {
    baseline = await checkBaseline();
  } catch (error) {
    return finish(
      [],
      [error instanceof Problem ? error.message : String(error)],
    );
  }
  if (problems.length) return finish([], problems);
  if (!plan.length) return finish([], ['No cases to run.']);

  async function checkBaseline(): Promise<Baseline> {
    const form = await fillBaseline(await prepare());
    for (const field of reached) {
      const value = element(form, field).value;
      const wanted = String(options.valid[field.name]);
      if (value !== wanted) {
        problems.push(
          `valid.${field.name} is ${show(wanted)}, but the ${field.type} input holds ${show(value)}. Pick a baseline the browser keeps as it is.`,
        );
      }
    }
    const check = await verdict(form, '', undefined);
    if (!check.ok || !check.value) {
      const result = await schema['~standard'].validate(
        options.input
          ? options.input(currentValues(form))
          : currentValues(form),
      );
      const issues = (result.issues ?? [])
        .map(
          (issue) => `${String(issueKey(issue) ?? '(form)')}: ${issue.message}`,
        )
        .join('; ');
      problems.push(`The schema rejects the baseline \`valid\`: ${issues}.`);
      return emptyBaseline();
    }
    const parsed = check.value as Record<string, unknown>;
    // Leave the last field, so blur-time validation runs everywhere.
    const last = reached[reached.length - 1];
    if (last) await driver.press(selector(last.name), 'Tab');
    await settle();
    for (const field of reached) {
      const el = element(form, field);
      if (el.getAttribute('aria-invalid') === 'true') {
        problems.push(
          `The form marks "${field.name}" aria-invalid at the baseline.`,
        );
      }
    }
    const before = new Set(lines(form));
    const linked = new Map(
      reached.map((field) => [field.name, linkedLines(element(form, field))]),
    );
    if (submitButton(form).matches(':disabled')) {
      problems.push(
        'The submit button is disabled at the baseline `valid`, so the form cannot submit it.',
      );
      return emptyBaseline();
    }
    const sentBefore = options.sent();
    const nativeBefore = nativeSubmits.length;
    await driver.click(SUBMIT);
    await settle();
    const payload = options.sent();
    if (nativeSubmits.length > nativeBefore) {
      problems.push(
        `The form submitted natively (${nativeSubmits[nativeBefore]}), and form fuzz blocked it: no request left the page. Handle the submit in JavaScript, prevent its default, and return the payload from \`sent\`.`,
      );
      return emptyBaseline();
    }
    if (Object.is(payload, sentBefore)) {
      const shown = lines(form).filter((line) => !before.has(line));
      problems.push(
        'The form did not submit the baseline `valid` (`sent()` returned the same value).' +
          (shown.length ? ` It showed: ${shown.join(' / ')}.` : ''),
      );
      return emptyBaseline();
    }
    if (typeof payload !== 'object' || payload === null) {
      problems.push(
        `\`sent()\` returned ${show(payload)}; it must return the submitted values as an object.`,
      );
      return emptyBaseline();
    }
    // The payload contract is fixed by the options, never guessed from the baseline.
    for (const m of mismatches(payload, contract(check.values, parsed))) {
      problems.push(
        `At the baseline, ${describeMismatch(m)} (the contract is the ${options.payload === 'raw' ? "form's text" : "schema's output"}). Make \`sent\` return what the form submitted${options.payload === 'raw' ? '' : ", pass `payload: 'raw'` if it submits the text as typed"}, or \`ignore\` keys the contract does not cover.`,
      );
    }
    for (const field of reached) {
      field.emptyRejected = !(await verdict(form, field.name, '')).ok;
    }
    const success = new Set(
      form.isConnected ? lines(form).filter((line) => !before.has(line)) : [],
    );
    return { lines: before, linked, success };
  }

  /** What the payload should hold: the schema's output, or the form's text. */
  function contract(
    values: Record<string, unknown>,
    parsed: Record<string, unknown> | undefined,
  ): Record<string, unknown> | undefined {
    return options.payload === 'raw' ? values : parsed;
  }

  /** Every key of the contract the payload gets wrong, not only the edited field. */
  function mismatches(
    payload: unknown,
    expected: Record<string, unknown> | undefined,
  ): PayloadMismatch[] {
    if (!expected) return [];
    const sent = (
      typeof payload === 'object' && payload !== null ? payload : {}
    ) as Record<string, unknown>;
    // Both sides' keys: a key the form adds is as wrong as one it drops.
    const has = (object: Record<string, unknown>, key: string) =>
      Object.prototype.hasOwnProperty.call(object, key) &&
      object[key] !== undefined;
    const keys = new Set([...Object.keys(expected), ...Object.keys(sent)]);
    const found: PayloadMismatch[] = [];
    for (const key of keys) {
      if (ignore.has(key)) continue;
      const inSent = has(sent, key);
      const inExpected = has(expected, key);
      if (!inSent && !inExpected) continue;
      if (inSent && inExpected && same(sent[key], expected[key])) continue;
      found.push({
        key,
        sent: sent[key],
        expected: expected[key],
        ...(inSent && !inExpected ? { presence: 'extra' as const } : {}),
        ...(!inSent && inExpected ? { presence: 'missing' as const } : {}),
      });
    }
    return found;
  }

  function emptyBaseline(): Baseline {
    return { lines: new Set(), linked: new Map(), success: new Set() };
  }

  function currentValues(form: HTMLFormElement): Record<string, unknown> {
    const values: Record<string, unknown> = { ...options.valid };
    for (const field of reached)
      values[field.name] = element(form, field).value;
    return values;
  }

  // The cases.
  const cases: FormFuzzCase[] = [];
  const shrunk = new Set<string>();
  try {
    await runAll();
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return finish(cases, [error.message]);
  }
  return finish(cases, []);

  async function runAll() {
    for (const planned of plan) {
      const field = reached.find((f) => f.name === planned.field)!;
      let result = await runCase(planned, field, planned.input);
      // Shrink the first long input behind each cause; short ones read fine as
      // they are. A maxlength cut or an unannounced error shows with any input
      // long or wrong enough, so its minimal input would say nothing.
      const target = result.findings.find(
        (f) =>
          !shrunk.has(f.cause) &&
          f.kind !== 'unannounced-error' &&
          !(f.kind === 'silent-rewrite' && result.rewrite === 'truncated'),
      );
      if (
        target &&
        shrinkSteps > 0 &&
        !planned.exact &&
        Array.from(planned.input).length > 12
      ) {
        shrunk.add(target.cause);
        const { minimal } = await shrinkInput(
          planned.input,
          async (candidate) =>
            (await runCase(planned, field, candidate)).findings.some(
              (f) => f.cause === target.cause,
            ),
          shrinkSteps,
        );
        if (minimal !== planned.input) {
          result = {
            ...result,
            findings: result.findings.map((f) =>
              f === target ? { ...f, minimal } : f,
            ),
          };
        }
      }
      cases.push(result);
      options.onCase?.(result);
    }
  }

  async function runCase(
    planned: PlannedCase,
    field: Reached,
    input: string,
  ): Promise<FormFuzzCase> {
    const base = {
      id: planned.id,
      field: field.name,
      tag: planned.tag,
      about: planned.about,
      entry: planned.entry,
      input,
    };
    const errors: string[] = [];
    const onError = (event: ErrorEvent | PromiseRejectionEvent) => {
      const reason =
        'reason' in event ? event.reason : (event.error ?? event.message);
      errors.push(
        reason instanceof Error
          ? `${reason.name}: ${reason.message}`
          : String(reason),
      );
      // Reported as a crash finding: keep the test runner from failing on it too.
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const form = await fillBaseline(await prepare(), field.name);
    const el = element(form, field);
    const target = selector(field.name);
    let dom = el.value;
    let entryError: unknown;
    const nativeBefore = nativeSubmits.length;
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onError, true);
    try {
      try {
        if (input !== '') {
          if (planned.entry === 'fill') await driver.fill(target, input);
          else if (planned.entry === 'insert')
            await driver.insert(target, input);
          else await driver.type(target, input);
        }
        if (el.isConnected) {
          await driver.press(target, 'Tab');
          await settle();
        }
        // Read after leaving the field: an app that reformats on blur rewrites too.
        dom = el.value;
      } catch (error) {
        entryError = error;
      }
      // A form that crashed mid-entry leaves the driver nothing to type into.
      if (entryError !== undefined && el.isConnected && !errors.length) {
        return skipped(
          base,
          `the driver could not enter it: ${firstLine(entryError)}`,
        );
      }

      const schemaDom = await verdict(form, field.name, undefined);
      const schemaInput = await verdict(form, field.name, input);
      // The field itself, and any field the schema's issues name, such as a
      // confirmation field a refinement files its issue under.
      const targets = [
        field,
        ...(schemaDom.fields ?? [])
          .map((name) => reached.find((f) => f.name === name))
          .filter((f): f is Reached => f !== undefined && f !== field),
      ].map((f) => ({ name: f.name, el: element(form, f) }));
      const afterBlur = readUi(form, targets);
      const sentBefore = options.sent();
      const button = el.isConnected
        ? form.querySelector<HTMLElement>(SUBMIT)
        : null;
      // A disabled submit button is the form refusing: there is nothing to click.
      const disabled = button?.matches(':disabled') ?? false;
      if (button && !disabled) {
        try {
          await driver.click(SUBMIT);
        } catch (error) {
          if (form.isConnected && el.isConnected && !errors.length) {
            return skipped(
              base,
              `the driver could not submit: ${firstLine(error)}`,
            );
          }
        }
      }
      await settle();
      if (nativeSubmits.length > nativeBefore) {
        problems.push(
          `${planned.id}: the form submitted natively (${nativeSubmits[nativeBefore]}), and form fuzz blocked it.`,
        );
        return skipped(
          base,
          'the form submitted natively; form fuzz blocked it',
        );
      }
      const payload = options.sent();
      const submitted = !Object.is(payload, sentBefore);
      const afterSubmit = readUi(form, targets);
      if (afterSubmit.nativeInvalid && el.isConnected) {
        // Firefox hides its validation bubble only when the field turns valid. Left
        // open over a remounted form, it swallows every later click.
        await driver.fill(target, String(options.valid[field.name]));
        await settle();
      }
      const message = afterSubmit.message ?? afterBlur.message;
      const ui: FormFuzzUi = {
        ariaInvalid: afterBlur.ariaInvalid || afterSubmit.ariaInvalid,
        nativeInvalid: afterSubmit.nativeInvalid,
        disabled,
        announced: afterSubmit.message
          ? afterSubmit.announced
          : afterBlur.announced,
        submitted,
        invalid: false,
        ...(message === undefined ? {} : { message }),
      };
      // Only explicit marks count as invalid: other new text may be a thank-you.
      ui.invalid = ui.ariaInvalid || ui.nativeInvalid || disabled || !submitted;
      let crash = errors.length ? `threw ${errors[0]}` : undefined;
      if (!crash && !submitted && (!form.isConnected || !el.isConnected)) {
        crash =
          'left the page without submitting, as when an error boundary replaces it';
      }
      const sent = submitted
        ? (payload as Record<string, unknown> | undefined)?.[field.name]
        : undefined;
      const judgement = classify({
        id: planned.id,
        field: field.name,
        type: field.type,
        group: field.group,
        input,
        dom,
        maxlength: field.maxlength,
        emptyRejected: field.emptyRejected,
        suspect: planned.suspect,
        allowed: options.allow?.[field.name] ?? [],
        tag: planned.tag,
        schema: { input: plain(schemaInput), dom: plain(schemaDom) },
        ui,
        mismatches:
          submitted && schemaDom.ok
            ? mismatches(
                payload,
                contract(
                  schemaDom.values,
                  schemaDom.value as Record<string, unknown>,
                ),
              )
            : [],
        crash,
      });
      return {
        ...base,
        dom,
        schema: { input: plain(schemaInput), dom: plain(schemaDom) },
        ui,
        ...(submitted ? { sent } : {}),
        ...judgement,
      };
    } finally {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onError, true);
    }

    function readUi(
      form: HTMLFormElement,
      targets: { name: string; el: HTMLInputElement }[],
    ) {
      const shown = targets.filter(
        (t) => form.isConnected && t.el?.isConnected,
      );
      const ariaInvalid = shown.some((t) =>
        ['true', 'grammar', 'spelling'].includes(
          t.el.getAttribute('aria-invalid') ?? '',
        ),
      );
      const nativeInvalid =
        !form.noValidate && shown.some((t) => !t.el.validity.valid);
      const old = (line: string) =>
        baseline.lines.has(line) || baseline.success.has(line);
      // Explicit messages first: linked to a field, or in a live region. They
      // may quote the input ("Unknown name: …") and still be the error.
      const linked = shown.flatMap((t) => {
        const before = baseline.linked.get(t.name) ?? new Set<string>();
        return [...linkedLines(t.el)].filter((l) => !before.has(l));
      });
      const live = form.isConnected
        ? [...liveLines(form)].filter((line) => !old(line))
        : [];
      // Other new text only counts when it does not just echo the input,
      // like a preview of the name being typed.
      const echo = (line: string) =>
        (dom.length > 1 && line.includes(dom)) ||
        (input.length > 1 && line.includes(input));
      const fresh = form.isConnected
        ? lines(form).filter((line) => !old(line) && !echo(line))
        : [];
      const message = linked[0] ?? live[0] ?? fresh[0];
      return {
        ariaInvalid,
        nativeInvalid,
        message,
        announced: linked.length > 0 || live.length > 0,
      };
    }
  }

  function skipped(
    base: Omit<
      FormFuzzCase,
      'dom' | 'rewrite' | 'schema' | 'ui' | 'outcome' | 'findings' | 'waived'
    >,
    why: string,
  ): FormFuzzCase {
    const none: FormFuzzVerdict = { ok: false, issues: [] };
    return {
      ...base,
      dom: '',
      rewrite: 'none',
      schema: { input: none, dom: none },
      ui: {
        invalid: false,
        ariaInvalid: false,
        disabled: false,
        nativeInvalid: false,
        announced: false,
        submitted: false,
      },
      outcome: 'skipped',
      findings: [],
      waived: [],
      skipped: why,
    };
  }

  function finish(cases: FormFuzzCase[], extra: string[]): FormFuzzReport {
    const all = [...problems, ...extra.filter((p) => !problems.includes(p))];
    const findings: FormFuzzFinding[] = cases.flatMap((c) => c.findings);
    const causes = new Map<string, FormFuzzCause>();
    for (const finding of findings) {
      const known = causes.get(finding.cause);
      if (known) known.cases.push(finding.case);
      else {
        causes.set(finding.cause, {
          cause: finding.cause,
          kind: finding.kind,
          field: finding.field,
          example: finding,
          cases: [finding.case],
        });
      }
    }
    const summary = {
      cases: cases.length,
      passed: cases.filter((c) => c.outcome === 'pass').length,
      findings: findings.length,
      causes: causes.size,
      waived: cases.reduce((n, c) => n + c.waived.length, 0),
      skipped: cases.filter((c) => c.outcome === 'skipped').length,
    };
    return {
      ok:
        all.length === 0 &&
        unreached.length === 0 &&
        findings.length === 0 &&
        summary.skipped === 0 &&
        cases.length > 0,
      seed,
      browser: browserName(),
      driver: driver.name,
      fields,
      cases,
      findings,
      causes: [...causes.values()],
      problems: all,
      notes,
      unreached,
      summary,
      replay: [
        ...new Set([...causes.values()].map((cause) => cause.example.case)),
      ],
    };
  }
}

/** A verdict without the parsed object, for the report. */
function plain(v: FormFuzzVerdict & { value?: unknown }): FormFuzzVerdict {
  return v.ok
    ? { ok: true, output: v.output, issues: [] }
    : { ok: false, issues: v.issues };
}
