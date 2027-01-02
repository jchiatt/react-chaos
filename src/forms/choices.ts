import { show } from './classify';
import { inputType, namedControls } from './fields';

/** A control a person picks from, which form fuzz sets and does not type into. */
export type ChoiceKind = 'select' | 'checkbox' | 'radio';

export interface Choice {
  name: string;
  kind: ChoiceKind;
  /** The `fields` selector, if there is one. */
  selector?: string;
  /** The words for the control with nothing chosen. */
  unset: string;
  /** Its value is in a text input nobody can type into: see `isUnseenText`. */
  unseenText: boolean;
}

// Component libraries draw their own control and keep a native one beside it,
// out of sight. Radix, React Aria, Headless UI and Base UI all do.
const HIDDEN = '[aria-hidden="true"], [hidden]';
const BOX = '[role="checkbox"], [role="switch"]';
/** What stands around several controls, and around their error as well. */
export const GROUP = 'fieldset, [role="radiogroup"], [role="group"]';
const inQuotes = (text: string) => text.replace(/["\\]/g, '\\$&');
const DISABLED = ':disabled, [aria-disabled="true"]';
const LIST_BUTTON = '[role="combobox"], [aria-haspopup="listbox"]';

/**
 * A text input nobody can type into: out of the keyboard's and a screen
 * reader's way, and nowhere to be seen or clicked. Some libraries keep the
 * value of their dropdown in one (MUI and Base UI do), and so do traps for
 * robots. By its name alone it is a text field, as it always was. It is a
 * dropdown if `fields` points to the button beside it.
 */
export function isUnseenText(el: Element): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement) || !('type' in inputType(el)))
    return false;
  const form = el.closest('form');
  const hidden = el.closest('[aria-hidden="true"]');
  if (el.tabIndex >= 0 || !hidden || hidden.contains(form)) return false;
  for (let at: Element | null = el; at && at !== form; at = at.parentElement) {
    const style = getComputedStyle(at);
    const box = at.getBoundingClientRect();
    if (
      style.opacity === '0' ||
      style.visibility !== 'visible' ||
      (at === el && style.pointerEvents === 'none') ||
      (box.width <= 1 && box.height <= 1) ||
      // Off the page's top or left edge, where nobody can scroll to.
      box.right + window.scrollX <= 0 ||
      box.bottom + window.scrollY <= 0
    )
      return true;
  }
  return false;
}

/** What kind of choice an element is, or `undefined` for anything else. */
export function choiceKind(el: Element | undefined): ChoiceKind | undefined {
  if (!el) return undefined;
  if (el instanceof HTMLSelectElement || isUnseenText(el)) return 'select';
  const type = el instanceof HTMLInputElement ? el.type : undefined;
  if (type === 'checkbox' || el.matches(BOX)) return 'checkbox';
  if (type === 'radio' || el.matches('[role="radio"]')) return 'radio';
  return undefined;
}

/**
 * The control a person sees: the element itself, or what the library drew
 * beside its hidden one. `undefined` when that cannot be told.
 */
function faceOf(el: Element): Element | undefined {
  const hidden = el.closest(HIDDEN);
  // Around the whole form, it says nothing about this control.
  if (!hidden || hidden.contains(el.closest('form'))) return el;
  const role =
    choiceKind(el) === 'select' ? LIST_BUTTON : `${BOX}, [role="radio"]`;
  return [hidden.previousElementSibling, hidden.nextElementSibling].find(
    (beside): beside is Element => beside?.matches(role) ?? false,
  );
}

/** The control that holds the value of a library's dropdown, behind its button. */
function behindButton(button: Element | undefined): Element | undefined {
  // An input with that role is one a person types into.
  if (!button?.matches(LIST_BUTTON) || button instanceof HTMLInputElement)
    return undefined;
  const behind = button.nextElementSibling;
  if (!behind?.matches(HIDDEN)) return undefined;
  if (isUnseenText(behind)) return behind;
  return behind.matches('select')
    ? behind
    : (behind.querySelector('select') ?? undefined);
}

/** The selector for the button of the dropdown that an unseen text input belongs to. */
export function buttonSelector(
  form: HTMLFormElement,
  input: Element,
): string | undefined {
  const button = input.previousElementSibling;
  if (!button || behindButton(button) !== input) return undefined;
  const role = '[role="combobox"]';
  if (button.matches(role) && form.querySelectorAll(role).length === 1)
    return role;
  // Its id may be one that React makes anew for each mount.
  const name = input.getAttribute('name');
  return name ? `:has(+ [name="${inQuotes(name)}"])` : undefined;
}

/** The elements of one field's choice, as far as they are on the page. */
export function choiceControls(
  form: HTMLFormElement,
  name: string,
  selector: string | undefined,
): Element[] {
  let found: Element[];
  if (selector) {
    found = [...form.querySelectorAll(selector)];
    const behind = behindButton(found[0]);
    if (behind) return [behind];
  } else {
    // A hidden input of the same name sends the value of an unticked box.
    found = namedControls(form, name).filter(
      (el) => (el as HTMLInputElement).type !== 'hidden',
    );
  }
  const kind = choiceKind(found[0]);
  if (!kind || isUnseenText(found[0]!)) return [];
  const same = found.filter((el) => choiceKind(el) === kind);
  return kind === 'select'
    ? same.slice(0, 1)
    : same.map((el) => faceOf(el) ?? el);
}

/** The elements that can carry `aria-invalid` and the link to the error; none when a library hides them. */
export function choiceMarks(controls: Element[], form: Element): Element[] {
  const [first] = controls;
  // A library may mark either.
  if (first && isUnseenText(first))
    return [first, faceOf(first)].filter((el) => el !== undefined);
  const faces = controls.map(faceOf);
  if (faces.some((face) => !face)) return [];
  const group = controls[0]?.closest(GROUP);
  return [
    ...(faces as Element[]),
    ...(group && form.contains(group) ? [group] : []),
  ];
}

/** ARIA has `aria-invalid` for these, and not for a lone radio button, a `<fieldset>` or a button that opens a list. */
export const canBeMarked = (el: Element) =>
  el.matches(
    `select, input[type="checkbox"], ${BOX}, [role="combobox"], [role="radiogroup"]`,
  );

function tellChange(el: Element): void {
  for (const type of ['input', 'change'])
    el.dispatchEvent(new Event(type, { bubbles: true }));
}

const isOn = (el: Element) =>
  el instanceof HTMLInputElement
    ? el.checked
    : el.getAttribute('aria-checked') === 'true';
const valueOf = (el: Element) =>
  el instanceof HTMLInputElement ? el.value : el.getAttribute('value');
const isNothing = (value: unknown) =>
  value === undefined || value === null || value === '' || value === false;

/** Whether `valid` leaves the control as nobody had touched it. */
export function choosesNothing(wanted: unknown): boolean {
  return isNothing(wanted) || (Array.isArray(wanted) && !wanted.length);
}

/** Whether nothing is chosen now. */
export function isUnset(controls: Element[]): boolean {
  const [first] = controls;
  return choiceKind(first) === 'select'
    ? (first as HTMLSelectElement | HTMLInputElement).value === ''
    : !controls.some(isOn);
}

/** Whether a person can leave the control, or put it back, with nothing chosen. `fresh`: each case starts from a reset. */
export function canBeUnset(controls: Element[], fresh: boolean): boolean {
  const [first] = controls;
  if (!first) return false;
  if (controls.some((el) => el.matches(DISABLED)))
    return fresh && isUnset(controls);
  if (choiceKind(first) === 'checkbox') return true;
  if (fresh && isUnset(controls)) return true;
  return (
    first instanceof HTMLSelectElement &&
    !first.multiple &&
    [...first.options].some((o) => o.value === '' && !o.matches(':disabled'))
  );
}

const list = (values: (string | null)[]) => {
  const known = values.filter((v): v is string => !!v).map(show);
  return known.length > 8
    ? `${known.slice(0, 8).join(', ')}, …`
    : known.join(', ') || 'none';
};

/**
 * Chooses `wanted`, and says why if it cannot. It does to the page what
 * Playwright's `selectOption` and a click on the box do. A control that holds
 * the value already is left alone, as a person would leave it. With `look`, it
 * only says whether the control holds the value.
 */
export function choose(
  controls: Element[],
  name: string,
  wanted: unknown,
  look = false,
): string | undefined {
  const [first] = controls;
  if (!first) return 'it is not in the form';
  const other = 'it holds something else';
  const disabled = 'it is disabled, so nobody can set it';
  if (first instanceof HTMLSelectElement) {
    const options = [...first.options];
    const values = Array.isArray(wanted)
      ? wanted.map(String)
      : isNothing(wanted)
        ? first.multiple
          ? []
          : ['']
        : [String(wanted)];
    const held = options.filter((o) => o.selected).map((o) => o.value);
    if (
      first.multiple
        ? held.length === values.length && values.every((v) => held.includes(v))
        : first.value === values[0]
    )
      return undefined;
    if (look) return other;
    if (first.matches(':disabled')) return disabled;
    const chosen = values.map((value) =>
      options.find((o) => o.value === value && !o.matches(':disabled')),
    );
    const missing = values.find((_, i) => !chosen[i]);
    if (missing !== undefined)
      return `its <select> has no option a person can choose with the value ${show(missing)} (values: ${list(options.map((o) => o.value))})`;
    for (const o of options) o.selected = chosen.includes(o);
    tellChange(first);
    return undefined;
  }

  if (isUnseenText(first)) {
    const value = isNothing(wanted) ? '' : String(wanted);
    if (first.value === value) return undefined;
    if (look) return other;
    if (first.matches(':disabled')) return disabled;
    // Past React's own setter, which would take the change for its own.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(first, value);
    tellChange(first);
    return undefined;
  }

  let on: (el: Element) => boolean;
  if (choiceKind(first) === 'radio') {
    const value = isNothing(wanted) ? undefined : String(wanted);
    if (value !== undefined && !controls.some((el) => valueOf(el) === value))
      return `none of its radio buttons has the value ${show(value)} (values: ${list(controls.map(valueOf))})`;
    on = (el) => valueOf(el) === value;
  } else if (Array.isArray(wanted)) {
    const values = wanted.map(String);
    const missing = values.find(
      (v) => !controls.some((el) => valueOf(el) === v),
    );
    if (missing !== undefined)
      return `none of its checkboxes has the value ${show(missing)} (values: ${list(controls.map(valueOf))})`;
    on = (el) => values.includes(valueOf(el) ?? '');
  } else {
    const own = valueOf(first) ?? 'on';
    if (controls.length > 1)
      return `the form has ${controls.length} checkboxes for it, so \`valid\` needs a list of the ones to tick`;
    if (!isNothing(wanted) && wanted !== true && String(wanted) !== own)
      return `\`valid.${name}\` is ${show(wanted)}, and a checkbox takes true, false or ${show(own)}`;
    on = () => !isNothing(wanted);
  }
  for (const el of controls) {
    if (isOn(el) === on(el)) continue;
    // Choosing one radio button clears the others; none can be cleared alone.
    if (choiceKind(el) === 'radio' && !on(el)) continue;
    if (look) return other;
    if (el.matches(DISABLED)) return disabled;
    (el as HTMLElement).click();
  }
  return undefined;
}

/**
 * A choice in the form that has no name but fits what `valid` says: the
 * selector for it, when there is exactly one.
 */
export function guessSelector(
  form: HTMLFormElement,
  wanted: unknown,
): string | undefined {
  const unnamed = (selector: string) =>
    [...form.querySelectorAll(selector)].filter(
      (el) => !el.getAttribute('name'),
    );
  const only = (selector: string, found: Element[]) =>
    found.length === 1 && form.querySelectorAll(selector).length === 1;
  if (typeof wanted === 'string' && wanted !== '') {
    const option = `select:has(option[value="${inQuotes(wanted)}"])`;
    for (const selector of ['select', option])
      if (only(selector, unnamed(option))) return selector;
  }
  if (typeof wanted === 'string' && wanted !== '') {
    const inputs = unnamed('input').filter(isUnseenText);
    const button = inputs.length === 1 && buttonSelector(form, inputs[0]!);
    if (button) return button;
  }
  if (wanted !== true) {
    // One group's buttons all match.
    const radios = [...form.querySelectorAll('[role="radio"][value]')];
    const groups = new Set(
      radios.map((el) => el.closest('[role="radiogroup"]')),
    );
    if (groups.size === 1 && radios.some((el) => valueOf(el) === wanted))
      return '[role="radio"]';
  }
  if (wanted === true || wanted === 'on') {
    const boxes = unnamed(`input[type="checkbox"], ${BOX}`).filter(
      (el) => !el.closest(HIDDEN),
    );
    for (const selector of [
      '[role="checkbox"]',
      '[role="switch"]',
      '[type="checkbox"]',
    ])
      if (boxes[0]?.matches(selector) && only(selector, boxes)) return selector;
  }
  return undefined;
}
