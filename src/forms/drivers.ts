import type { FormFuzzDriver } from './types';

/** The parts of Vitest's Playwright command context the form fuzz commands use. */
interface PlaywrightLocator {
  focus(options: { timeout: number }): Promise<void>;
  fill(text: string, options: { timeout: number }): Promise<void>;
  press(key: string, options: { timeout: number }): Promise<void>;
  click(options: { timeout: number }): Promise<void>;
}

// A field that left the page fails fast instead of waiting out Playwright's default.
const wait = { timeout: 5000 };
interface PlaywrightCommandContext {
  page: {
    keyboard: {
      type(text: string): Promise<void>;
      insertText(text: string): Promise<void>;
    };
  };
  iframe: { locator(selector: string): PlaywrightLocator };
}

/**
 * Browser commands for Vitest Browser Mode with the Playwright provider. They
 * run in Node and drive the real browser: Playwright's keyboard types one key
 * per character (key events and all), and its `insertText` inserts text at
 * once, as an IME commits it (no paste event). Register
 * them in your Vitest config, then pass `vitestDriver(commands)` to
 * `fuzzForm`:
 *
 * ```ts
 * import { formFuzzCommands } from 'react-chaos/forms';
 * export default defineConfig({
 *   test: { browser: { provider: playwright(), commands: formFuzzCommands, … } },
 * });
 * ```
 *
 * Vitest's own `userEvent.type` is not used: in Chromium it types an emoji as
 * two broken halves, and it reads `{` and `[` as key names.
 */
export const formFuzzCommands = {
  async formFuzzType(
    context: PlaywrightCommandContext,
    selector: string,
    text: string,
  ) {
    await context.iframe.locator(selector).focus(wait);
    await context.page.keyboard.type(text);
  },
  async formFuzzInsert(
    context: PlaywrightCommandContext,
    selector: string,
    text: string,
  ) {
    await context.iframe.locator(selector).focus(wait);
    await context.page.keyboard.insertText(text);
  },
  async formFuzzFill(
    context: PlaywrightCommandContext,
    selector: string,
    text: string,
  ) {
    await context.iframe.locator(selector).fill(text, wait);
  },
  async formFuzzFillAll(
    context: PlaywrightCommandContext,
    entries: ReadonlyArray<readonly [string, string]>,
  ) {
    for (const [selector, text] of entries)
      await context.iframe.locator(selector).fill(text, wait);
  },
  async formFuzzPress(
    context: PlaywrightCommandContext,
    selector: string,
    key: string,
  ) {
    await context.iframe.locator(selector).press(key, wait);
  },
  async formFuzzClick(context: PlaywrightCommandContext, selector: string) {
    await context.iframe.locator(selector).click(wait);
  },
};

type Commands = {
  [K in Exclude<keyof typeof formFuzzCommands, 'formFuzzFillAll'>]: (
    selector: string,
    text: string,
  ) => Promise<void>;
} & {
  formFuzzFillAll(
    entries: ReadonlyArray<readonly [string, string]>,
  ): Promise<void>;
};

/**
 * The driver for Vitest Browser Mode: pass `commands` from `vitest/browser`,
 * with `formFuzzCommands` registered in the config.
 */
export function vitestDriver(commands: object): FormFuzzDriver {
  const c = commands as Partial<Commands>;
  const missing = Object.keys(formFuzzCommands).filter(
    (name) => typeof c[name as keyof Commands] !== 'function',
  );
  if (missing.length) {
    throw new Error(
      `react-chaos/forms: vitestDriver needs the form fuzz browser commands (${missing.join(', ')} are missing). Add \`commands: formFuzzCommands\` to test.browser in your Vitest config, with the Playwright provider.`,
    );
  }
  const all = c as Commands;
  return {
    name: 'playwright',
    type: (selector, text) => all.formFuzzType(selector, text),
    insert: (selector, text) => all.formFuzzInsert(selector, text),
    fill: (selector, text) => all.formFuzzFill(selector, text),
    fillAll: (entries) => all.formFuzzFillAll(entries),
    press: (selector, key) => all.formFuzzPress(selector, key),
    click: (selector) => all.formFuzzClick(selector, ''),
  };
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`react-chaos/forms: nothing matches ${selector}`);
  return found;
}

/** Selects the whole value, where the input allows it. */
function selectAll(el: HTMLElement) {
  el.focus();
  (el as HTMLInputElement).select?.();
}

/**
 * A driver that runs inside the page, for demos and replay in your app. It
 * enters text through the browser's own editing (`execCommand('insertText')`),
 * so `maxlength`, number and email sanitising apply as they do for a person:
 * in Chromium 159 and Firefox 155 it gave the same values as Playwright on
 * every corpus input. It sends no key events, so a field that filters keys in
 * `keydown` behaves differently, and leaving a field is a `blur()`. In CI, use
 * `vitestDriver`.
 */
export function pageDriver(): FormFuzzDriver {
  const insert = (text: string) => {
    if (!document.execCommand('insertText', false, text)) {
      throw new Error(
        'react-chaos/forms: this browser refused execCommand("insertText")',
      );
    }
  };
  return {
    name: 'page',
    async type(selector, text) {
      element(selector).focus();
      for (const char of text) insert(char);
    },
    async insert(selector, text) {
      element(selector).focus();
      if (text) insert(text);
    },
    async fill(selector, text) {
      const el = element(selector) as HTMLInputElement;
      if (el.type === 'date') {
        // What Playwright's fill does for a date input: set it, then tell the page.
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )!.set!;
        setter.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      selectAll(el);
      if (text) insert(text);
      else if (el.value !== '') document.execCommand('delete');
    },
    async fillAll(entries) {
      for (const [selector, text] of entries) await this.fill(selector, text);
    },
    async press(selector, key) {
      const el = element(selector);
      // A page cannot press real keys: leaving the field is a blur.
      if (key !== 'Tab') {
        throw new Error(
          `react-chaos/forms: pageDriver can only press Tab, not ${key}`,
        );
      }
      el.blur();
    },
    async click(selector) {
      const el = element(selector);
      el.focus();
      el.click();
    },
  };
}
