/**
 * Reads what a region put on the page. A region renders no element of its own,
 * so during a sweep of bad responses an empty `<template>` stands before and
 * after its children, and what lies between the two is the region's.
 */
export interface Marks {
  start: Element;
  end: Element;
}

/**
 * - `full`: there is something for a person to see.
 * - `loading`: nothing but a sign that something is on its way.
 * - `blank`: nothing at all.
 */
export type Content = 'full' | 'loading' | 'blank';

const LEAST_FIRST: readonly Content[] = ['blank', 'loading', 'full'];

/** Elements that show something without any text in them. */
const SHOWS = new Set(
  (
    'canvas video audio picture object embed iframe ' +
    'input textarea select button meter ' +
    // What an <svg> draws, but for the lines that need points of their own.
    'circle ellipse image line rect use'
  ).split(' '),
);

/** Roles an app gives to an element that it draws as one of those. */
const SHOWS_AS = new Set(
  (
    'img button checkbox combobox radio searchbox slider spinbutton ' +
    'switch textbox'
  ).split(' '),
);

/** Elements whose content nobody sees, at least not there. */
const SILENT = new Set(
  (
    'script style template noscript title desc ' +
    'defs symbol clipPath mask marker pattern'
  ).split(' '),
);

/** Text that shows: neither white space nor the zero-width characters that skeletons use. */
const VISIBLE_TEXT = /[^\s\u200b-\u200d\u2060\ufeff]/;

const isElement = (node: Node): node is Element => node.nodeType === 1;
const isText = (node: Node) => node.nodeType === 3 || node.nodeType === 4;

const styleOf = (element: Element) =>
  element.ownerDocument.defaultView?.getComputedStyle(element);

/** Whether `element` is hidden with all that is in it. */
const isHidden = (element: Element, style = styleOf(element)) =>
  element.hasAttribute('hidden') || style?.display === 'none';

/**
 * Whether `visibility` hides an element. What is in it inherits that, but can
 * be visible again, so it has to be looked at all the same.
 */
const isInvisible = (style: ReturnType<typeof styleOf>) =>
  style?.visibility === 'hidden' || style?.visibility === 'collapse';

/** The element around `node`. That of a shadow root is its host. */
function elementAround(node: Node): Element | undefined {
  const around = node.parentNode;
  if (!around) return undefined;
  if (isElement(around)) return around;
  return (around as Partial<ShadowRoot>).host;
}

/** Whether what stands beside `node` inherits that it is invisible. */
function isInvisibleBeside(node: Node): boolean {
  const around = elementAround(node);
  return !!around && isInvisible(styleOf(around));
}

/** An image without an address and without words for it shows nothing. */
const isImage = (element: Element) =>
  ['src', 'srcset', 'alt'].some((name) => element.getAttribute(name));

function showsByItself(element: Element, name: string): boolean {
  if (name === 'img') return isImage(element);
  if (name === 'input') return element.getAttribute('type') !== 'hidden';
  if (name === 'path') return !!element.getAttribute('d');
  if (name === 'polyline' || name === 'polygon') {
    return !!element.getAttribute('points');
  }
  return (
    SHOWS.has(name) ||
    SHOWS_AS.has(element.getAttribute('role') ?? '') ||
    // A bar that says how far something is shows that. One that does not, waits.
    (isProgress(element, name) &&
      (element.hasAttribute('value') ||
        element.hasAttribute('aria-valuenow'))) ||
    element.getAttribute('contenteditable') === 'true'
  );
}

/** Whether `element` says that it is still loading. */
const saysLoading = (element: Element, name: string) =>
  element.getAttribute('aria-busy') === 'true' || isProgress(element, name);

const isProgress = (element: Element, name: string) =>
  name === 'progress' || element.getAttribute('role') === 'progressbar';

const more = (a: Content, b: Content) =>
  LEAST_FIRST.indexOf(a) > LEAST_FIRST.indexOf(b) ? a : b;

/** `sees` tells whether a person sees what stands directly in an element. */
type Sees = (style: ReturnType<typeof styleOf>) => boolean;

function most(nodes: Iterable<Node>, seen: boolean, sees: Sees): Content {
  let found: Content = 'blank';
  for (const node of nodes) {
    found = more(found, contentOf(node, seen, sees));
    if (found === 'full') break;
  }
  return found;
}

function contentOf(node: Node, seen: boolean, sees: Sees): Content {
  if (isText(node)) {
    return seen && VISIBLE_TEXT.test(node.nodeValue ?? '') ? 'full' : 'blank';
  }
  if (!isElement(node)) return 'blank';
  const name = node.localName;
  if (SILENT.has(name)) return 'blank';
  const style = styleOf(node);
  if (isHidden(node, style)) return 'blank';
  const visible = sees(style);
  // Whatever its role, an <svg> shows what is drawn in it.
  if (visible && name !== 'svg' && showsByItself(node, name)) return 'full';
  const inside = most(node.childNodes, visible, sees);
  const inShadow = node.shadowRoot
    ? most(node.shadowRoot.childNodes, visible, sees)
    : 'blank';
  return more(
    more(inside, inShadow),
    visible && saysLoading(node, name) ? 'loading' : 'blank',
  );
}

function* between({ start, end }: Marks): Generator<Node> {
  for (let node = start.nextSibling; node && node !== end;) {
    yield node;
    node = node.nextSibling;
  }
}

/**
 * `page` holds the app, and what is around the app does not count. So if the
 * app was mounted in something invisible, which all of it inherits,
 * `visibility` tells nothing.
 */
const seesIn = (page: Marks): Sees =>
  isInvisibleBeside(page.start) ? () => true : (style) => !isInvisible(style);

/** What there is to see between two marks. */
export function contentBetween(marks: Marks, page: Marks = marks): Content {
  const sees = seesIn(page);
  const around = elementAround(marks.start);
  return most(between(marks), !around || sees(styleOf(around)), sees);
}

/**
 * Whether something around a region hides it as a whole. What is around the app
 * does not count here either. When React hides a region, because a `<Suspense>`
 * around it suspends again, the region is not registered.
 */
export function isHiddenFromOutside({ start }: Marks, page: Marks): boolean {
  const end = page.start.parentNode;
  for (let node = start.parentNode; node && node !== end;) {
    if (isElement(node)) {
      if (isHidden(node)) return true;
      node = node.parentNode;
    } else node = (node as Partial<ShadowRoot>).host ?? null;
  }
  return false;
}

/** The same for `visibility`, when nothing in the region is visible again. */
export const isInvisibleFromOutside = (marks: Marks, page: Marks): boolean =>
  marks.start.parentNode !== page.start.parentNode &&
  isInvisibleBeside(marks.start) &&
  contentBetween(marks, page) === 'blank';

/** What changes on an element, besides what is in it, when its data arrives. */
const TELLING = ['src', 'alt', 'hidden', 'aria-busy', 'd', 'points'];

/**
 * How the part between two marks looks, as text that can be compared: its
 * elements, its words and what is in its fields, without those of the regions
 * inside it. `inner` leads from the start of each region to its end.
 */
export function lookBetween(
  marks: Marks,
  inner: ReadonlyMap<Node, Node>,
): string {
  const parts: string[] = [];
  const read = (nodes: Iterable<Node>) => {
    let until: Node | undefined;
    for (const node of nodes) {
      if (until) {
        if (node === until) until = undefined;
        continue;
      }
      until = inner.get(node);
      if (until) continue;
      if (isText(node)) parts.push(JSON.stringify(node.nodeValue));
      if (!isElement(node) || SILENT.has(node.localName)) continue;
      const { value, checked } = node as Partial<HTMLInputElement>;
      parts.push(`<${node.localName}`);
      for (const name of TELLING) {
        if (node.hasAttribute(name)) {
          parts.push(`${name}=${node.getAttribute(name)}`);
        }
      }
      if ((node as HTMLElement).style?.display === 'none') parts.push('none');
      if (value !== undefined) parts.push(JSON.stringify(value));
      if (checked) parts.push('checked');
      parts.push('>');
      read(node.childNodes);
      if (node.shadowRoot) read(node.shadowRoot.childNodes);
      parts.push('</>');
    }
  };
  read(between(marks));
  return parts.join(' ');
}

/** Elements that begin and end a line, whatever a style sheet makes of them. */
const LINES = new Set(
  (
    'address article aside blockquote br caption dd details dialog div dl dt ' +
    'fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr ' +
    'legend li main menu nav ol optgroup p pre search section summary table ' +
    'tbody tfoot thead tr ul'
  ).split(' '),
);

/** Elements whose content only shows where the element itself does not work. */
const INSTEAD = new Set(
  'audio canvas iframe meter object progress video'.split(' '),
);

/** Fields in which nobody reads a value: a tick, a slider, dots for a password. */
const WORDLESS = new Set(
  'checkbox color file hidden image password radio range'.split(' '),
);

/**
 * Characters that nobody sees and that only get in the way in a test file:
 * soft hyphens, zero-width spaces, and marks for the direction of text. Those
 * that join letters or emoji stay.
 */
const UNSEEN =
  /[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

/** What an image or a field says by itself. What is in any other is read. */
function ownWords(element: Element, name: string): string | undefined {
  if (name === 'img' || element.getAttribute('role') === 'img') {
    const label =
      element.getAttribute('alt') || element.getAttribute('aria-label');
    if (label) return `[image: ${label}]`;
    return name === 'img' ? '' : undefined;
  }
  if (name === 'input') {
    const { type, value, placeholder } = element as HTMLInputElement;
    if (type === 'password') return value ? '' : placeholder;
    return WORDLESS.has(type) ? '' : value || placeholder;
  }
  if (name === 'textarea') {
    const { value, placeholder } = element as HTMLTextAreaElement;
    return value || placeholder;
  }
  if (name === 'select') {
    const { selectedOptions } = element as HTMLSelectElement;
    return [...selectedOptions].map(({ text }) => text).join(', ');
  }
  return INSTEAD.has(name) ? '' : undefined;
}

/**
 * The words in `nodes`, as a person reads them: one line for each block, in the
 * order of the page. It goes by the names of the elements, so that it reads the
 * same with and without style sheets. What lies between two nodes of `inner` is
 * left out, and so is the text of a node in `old`.
 */
function wordsIn(
  nodes: Iterable<Node>,
  seen: boolean,
  sees: Sees,
  inner: ReadonlyMap<Node, Node>,
  old?: ReadonlySet<Node>,
): string {
  let said = '';
  const read = (nodes: Iterable<Node>, seen: boolean) => {
    let until: Node | undefined;
    let afterElement = false;
    for (const node of nodes) {
      if (until) {
        if (node === until) until = undefined;
        continue;
      }
      until = inner.get(node);
      if (until) said += '\n';
      else if (isText(node)) {
        if (seen && !old?.has(node)) {
          said += (node.nodeValue ?? '').replace(/\s+/g, ' ');
        }
        afterElement = false;
      } else if (isElement(node) && !SILENT.has(node.localName)) {
        const style = styleOf(node);
        if (isHidden(node, style)) continue;
        const name = node.localName;
        // Two elements side by side are seldom one word.
        const edge = LINES.has(name) ? '\n' : afterElement ? ' ' : '';
        afterElement = true;
        said += edge;
        const visible = sees(style);
        const own = ownWords(node, name);
        if (own !== undefined) {
          if (visible && !old?.has(node)) said += own.replace(/\s+/g, ' ');
        } else if (name === 'details' && !node.hasAttribute('open')) {
          const summary = [...node.children].find(
            ({ localName }) => localName === 'summary',
          );
          read(summary ? [summary] : [], visible);
        } else {
          if (node.shadowRoot) read(node.shadowRoot.childNodes, visible);
          read(node.childNodes, visible);
        }
        if (edge === '\n') said += edge;
      }
    }
  };
  read(nodes, seen);
  return said
    .split('\n')
    .map((line) => line.replace(UNSEEN, '').replace(/\s+/g, ' ').trim())
    .filter((line) => VISIBLE_TEXT.test(line))
    .join('\n');
}

/**
 * The words between two marks, without those of the regions inside: `inner`
 * leads from the start of each region to its end.
 */
export function wordsBetween(
  marks: Marks,
  page: Marks,
  inner: ReadonlyMap<Node, Node>,
): string {
  const sees = seesIn(page);
  const around = elementAround(marks.start);
  return wordsIn(between(marks), !around || sees(styleOf(around)), sees, inner);
}

/**
 * The words on the rest of the document, where a portal puts a dialog or a
 * toast. What stood there before the app was mounted, `old`, is not the app's.
 */
export function wordsElsewhere(
  page: Marks,
  inner: ReadonlyMap<Node, Node>,
  old: ReadonlySet<Node>,
): string {
  const { body } = page.start.ownerDocument;
  return wordsIn(
    body.childNodes,
    !isInvisible(styleOf(body)),
    (style) => !isInvisible(style),
    new Map([...inner, [page.start, page.end]]),
    old,
  );
}
