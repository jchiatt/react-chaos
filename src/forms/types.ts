import type { StandardSchemaV1 } from './standard';

/** The input types form fuzz knows how to drive. */
export type FormFuzzInputType =
  | 'text'
  | 'search'
  | 'email'
  | 'url'
  | 'tel'
  | 'password'
  | 'number'
  | 'date'
  | 'textarea';

/** The corpus a field gets, chosen from its input type and its schema. */
export type FormFuzzGroup =
  'text' | 'email' | 'url' | 'tel' | 'number' | 'date';

/**
 * How a case enters its input. `type` presses one key per character;
 * `insert` inserts the whole text at once, the way an IME commits text (it
 * fires no paste event and sets no clipboard data, so `onPaste` handlers are
 * not exercised); `fill` sets the value the way a date picker does.
 */
export type FormFuzzEntry = 'type' | 'insert' | 'fill';

/** A kind of disagreement between the schema, the form and the payload. */
export type FormFuzzFindingKind =
  /** The browser changed the input on its way into the field, and the change matters. */
  | 'silent-rewrite'
  /** The schema rejects the value, but the form submitted it. */
  | 'ui-accepts-invalid'
  /** The schema accepts the value, but the form refused it. */
  | 'ui-rejects-valid'
  /** The form refused the value, but a screen reader would not hear why. */
  | 'unannounced-error'
  /** The form submitted something other than what the schema parsed. */
  | 'payload-mismatch'
  /** The form threw, or went off screen without submitting. */
  | 'crash'
  /** The schema accepted an input that is almost always a bug to accept. */
  | 'suspect-accept';

/**
 * Moves real input into the page. Each method gets a CSS selector for one
 * element in the document under test. Use `vitestDriver(commands)` in Vitest
 * Browser Mode, or `pageDriver()` for in-app demos.
 */
export interface FormFuzzDriver {
  /** A short name for reports, such as `playwright` or `page`. */
  readonly name: string;
  /** Focus the element and type `text` one key per character. */
  type(selector: string, text: string): Promise<void>;
  /** Focus the element and insert `text` at once, with no paste event. */
  insert(selector: string, text: string): Promise<void>;
  /** Replace the element's value with `text`, as a picker or autofill does. `''` clears it. */
  fill(selector: string, text: string): Promise<void>;
  /** Optional: fill several elements in one go, which saves round trips. */
  fillAll?(
    entries: ReadonlyArray<readonly [selector: string, text: string]>,
  ): Promise<void>;
  /** Press a key with the element focused. Form fuzz presses `Tab` to leave a field. */
  press(selector: string, key: string): Promise<void>;
  /** Click the element. */
  click(selector: string): Promise<void>;
}

export interface FormFuzzOptions {
  /** Any string. The same seed runs the same cases in the same order. */
  seed: string;
  /** The schema the form is meant to agree with: any Standard Schema object schema. */
  schema: StandardSchemaV1;
  /**
   * The form. Pass a function when `reset` replaces the element, so each case
   * finds the current one.
   */
  form: HTMLFormElement | (() => HTMLFormElement | null | undefined);
  /** How input reaches the page. See `vitestDriver` and `pageDriver`. */
  driver: FormFuzzDriver;
  /**
   * A valid value for every field: the baseline each case changes one field
   * of. It must pass the schema and the form, or the run reports a problem
   * and no cases.
   *
   * A `<select>`, a checkbox and radio buttons are set from here before each
   * case: the value of the option, `true` or `false` for a checkbox (or the
   * value it sends, `'on'` by default), a list for several. The schema gets
   * what is written here, as is.
   */
  valid: Record<string, unknown>;
  /**
   * Returns the last payload the form submitted, or `undefined`. A new submit
   * must return a new object; form fuzz compares by identity.
   */
  sent: () => unknown;
  /**
   * Puts the form back to its first render before each case, such as a
   * rerender with a new `key`. Without it, each case refills every field,
   * and state such as "touched" carries over.
   */
  reset?: (() => void | Promise<void>) | undefined;
  /** Run at most this many cases, chosen by the seed. Default: all of them. */
  budget?: number | undefined;
  /** Run only these case ids, such as `['tip/locale-comma']`. */
  only?: readonly string[] | undefined;
  /** Fields to skip: not fuzzed, not reported as unreached, and left out of the payload check. */
  ignore?: readonly string[] | undefined;
  /** CSS selectors, inside the form, for fields whose input has no matching `name`. */
  fields?: Record<string, string> | undefined;
  /** CSS selector for the submit button, inside the form. Default: the form's first submit button. */
  submit?: string | undefined;
  /**
   * Waives suspect accepts per field, by case tag, suspect name or case id:
   * `{ website: ['scheme-data'] }`. Waived cases are listed, not counted.
   */
  allow?: Record<string, readonly string[]> | undefined;
  /**
   * Turns the form's text values into what the schema receives, when the form
   * converts them before validating. Default: the values as they are.
   */
  input?: ((values: Record<string, unknown>) => unknown) | undefined;
  /**
   * What the payload should hold: `parsed`, the schema's output (default),
   * or `raw`, the form's text values. Every key is compared, not only the
   * field a case changed.
   */
  payload?: 'parsed' | 'raw' | undefined;
  /** Waits for the form to react after each action. Default: two animation frames. */
  settle?: (() => Promise<void>) | undefined;
  /**
   * Shrink the first long input (over 12 characters) behind each cause to the
   * fewest characters that still show the same cause. Unannounced errors and
   * maxlength cuts are not shrunk: any input shows them. `true` allows 64
   * reruns per cause, a number sets the limit, `false` turns it off.
   * Default `true`.
   */
  shrink?: boolean | number | undefined;
  /** Called with each case as it finishes, for progress. */
  onCase?: ((result: FormFuzzCase) => void) | undefined;
}

/** What the schema made of one value. */
export interface FormFuzzVerdict {
  /** The schema accepted the whole form. */
  ok: boolean;
  /** The parsed field value, when `ok`. */
  output?: unknown;
  /** Every issue's message, when not `ok`, whichever field it names. */
  issues: string[];
  /** The fields the issues name; none for an issue on the whole form. */
  fields?: string[];
}

/** What the form showed after one case. */
export interface FormFuzzUi {
  /** The form refused the value: `aria-invalid`, browser validation, a disabled or blocked submit. */
  invalid: boolean;
  /** `aria-invalid="true"` on the field, or on a field the schema's issues name. */
  ariaInvalid: boolean;
  /** The submit button was disabled, so form fuzz did not click it. */
  disabled: boolean;
  /** The browser's own constraint validation failed, and the form uses it. */
  nativeInvalid: boolean;
  /** Error text that appeared, if any. */
  message?: string;
  /** The message is linked to the field (`aria-describedby` or `aria-errormessage`) or sits in a live region. */
  announced: boolean;
  /** The form submitted. */
  submitted: boolean;
}

export interface FormFuzzFinding {
  kind: FormFuzzFindingKind;
  /**
   * The bug behind it, such as `name: maxlength=6 cuts text the schema
   * allows`. Many inputs can hit one cause; the report groups them.
   */
  cause: string;
  /** The case id, such as `tip/locale-comma`; pass it in `only` to replay. */
  case: string;
  field: string;
  message: string;
  input: string;
  /** The shortest input found that shows the same cause, when shorter than `input`. */
  minimal?: string;
}

export interface FormFuzzCase {
  /** `field/tag`, stable across runs and seeds. */
  id: string;
  field: string;
  tag: string;
  /** Why the corpus has this input. */
  about: string;
  entry: FormFuzzEntry;
  input: string;
  /** The field's value after entry. */
  dom: string;
  /** In a case that leaves a dropdown, checkbox or radio buttons unset: how, such as `left unticked`. */
  unset?: string;
  /**
   * What the browser did to the input: `none`; `benign` (line breaks or
   * spaces removed, a Unicode domain written as punycode); `truncated` by
   * `maxlength`; `same` (changed, with the same meaning to the schema); or
   * `changed`.
   */
  rewrite: 'none' | 'benign' | 'truncated' | 'same' | 'changed';
  schema: { input: FormFuzzVerdict; dom: FormFuzzVerdict };
  ui: FormFuzzUi;
  /** The field's value in the payload, when the form submitted. */
  sent?: unknown;
  outcome: 'pass' | 'finding' | 'waived' | 'skipped';
  findings: FormFuzzFinding[];
  /** Suspect accepts waived by `allow`. */
  waived: FormFuzzFinding[];
  /** Why the case could not run, when skipped. */
  skipped?: string;
}

export interface FormFuzzField {
  name: string;
  /** The input type, or `undefined` when the field has no input form fuzz can type into. */
  type?: FormFuzzInputType;
  /**
   * Set when the field is a `<select>`, a checkbox or radio buttons, which
   * form fuzz chooses from `valid` before each case. It types nothing into
   * it, so `reached` is `false`, but it is not in `unreached` either. The one
   * thing tested of it is `name/empty`, where the form allows that.
   */
  choice?: 'select' | 'checkbox' | 'radio';
  group?: FormFuzzGroup;
  reached: boolean;
  /** Why the field was not reached. */
  reason?: string;
  /** Set when nobody can type into the input, though form fuzz does: what to add instead. Its findings may be faults no person can meet. */
  unseen?: string;
  /** Limits read from the schema and the input. */
  limits: {
    required: boolean;
    minLength?: number;
    maxLength?: number;
    minimum?: number;
    maximum?: number;
    integer?: boolean;
    format?: string;
    /** The input's own `maxlength`. */
    maxlengthAttribute?: number;
  };
}

/** One bug, and every case that hit it. */
export interface FormFuzzCause {
  cause: string;
  kind: FormFuzzFindingKind;
  field: string;
  /** The first case's finding, as an example. */
  example: FormFuzzFinding;
  /** Every case id that hit this cause, in run order. */
  cases: string[];
}

export interface FormFuzzReport {
  /** No problems, no unreached fields, no unwaived findings, no skipped cases. */
  ok: boolean;
  seed: string;
  /** The browser and its major version, such as `chromium 159`. */
  browser: string;
  driver: string;
  fields: FormFuzzField[];
  cases: FormFuzzCase[];
  findings: FormFuzzFinding[];
  /** The findings grouped by the bug behind them: what to fix. */
  causes: FormFuzzCause[];
  /** Setup and baseline problems: when there are any, no case ran. */
  problems: string[];
  /** Things worth knowing that are not failures, such as a schema with no JSON Schema. */
  notes: string[];
  /** Schema fields with no control form fuzz could type into or choose from. */
  unreached: string[];
  summary: {
    cases: number;
    passed: number;
    findings: number;
    causes: number;
    waived: number;
    skipped: number;
  };
  /** The case ids of the causes' examples, for `only`. A case that shows two causes is there once. */
  replay: string[];
}
