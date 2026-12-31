// font-200: text twice the size, as for a reader who has doubled the font
// size in the browser's settings.
//
// `rem` follows the page's root element, so the root has to grow. But the
// page is not the gallery's: `<Gallery>` stands in one, and other cells and
// tests share it. So the root is never larger across an `await`. Each time
// the cell is rendered or measured, `at` enlarges it, runs that, and puts it
// back, all in one task, which the browser does not paint. In between, a
// style sheet for this cell alone holds what the larger root had changed, so
// the cell keeps its size on screen, for axe, and for its own scripts.

/** Marks an element that the cell's style sheet holds. */
export const ZOOM_MARK = 'data-chaos-zoom';

export interface TextZoom {
  /** Runs `task`, which must be synchronous, with the page's root font size scaled. */
  at(task: () => void): void;
  /** The cell has been measured: from now on follow its changes at leisure. */
  relax(): void;
  remove(): void;
}

/** Scales text in `rem`, `em` and `%` in `container`, which has just been put on the page. */
export function zoomText(container: HTMLElement, scale: number): TextZoom {
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  const root = doc.documentElement;
  const scaled = (el: Element) =>
    `${scale * parseFloat(win.getComputedStyle(el).fontSize)}px`;
  let rootSize = '';
  const scaleSizes = () =>
    quietly(doc, () => {
      container.style.fontSize = '';
      rootSize = scaled(root);
      // Its own size in px, so that it is the same whether the page sizes its
      // body in rem (which grows with the root) or in px (which does not).
      container.style.fontSize = scaled(container);
    });
  scaleSizes();

  const sheet = doc.createElement('style');
  container.after(sheet);
  // Rows of a table look alike: they share a rule, or a long one would be slow.
  const marks = new Map<string, string>();

  let relaxed = false;
  const at = (task: () => void) => {
    const unscroll = scrolls(doc);
    const { style } = root;
    const hadStyle = root.hasAttribute('style');
    const own = style.cssText;
    const ownFont = style.getPropertyValue('font-size');
    const ownPriority = style.getPropertyPriority('font-size');
    const held = sheet.textContent;
    quietly(doc, () => (sheet.textContent = ''));
    quietly(doc, () => style.setProperty('font-size', rootSize, 'important'));
    const larger = style.cssText;
    let large: Look[] = [];
    try {
      task();
      large = looks(container, win);
    } finally {
      quietly(doc, () => {
        if (style.cssText === larger) style.cssText = own;
        // Something set another style on the root meanwhile, as a theme does:
        // that stays, and so does a font size of its own.
        else if (style.getPropertyValue('font-size') === rootSize)
          style.setProperty('font-size', ownFont, ownPriority);
        // Read first: Chromium leaves `style=""` if it has not yet written it out.
        if (!hadStyle && !root.getAttribute('style'))
          root.removeAttribute('style');
      });
      const next = differences(large);
      const hold = () => (sheet.textContent = rules(next, marks));
      if (relaxed) {
        // From what was on screen to what is now: `:hover` may have a transition.
        quietly(doc, () => (sheet.textContent = held));
        hold();
      } else quietly(doc, hold);
      unscroll();
    }
  };

  // What the component adds or changes later is held too: before it is painted
  // while the cell is checked, and after that when there is time. Then a
  // person may point at it, and `:hover` and the like must show as well.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cost = 0;
  const again = () => {
    // Measuring would cut this short. Its end is one of the EVENTS.
    if (relaxed && inTransition(container)) return;
    const start = performance.now();
    at(() => {});
    cost = performance.now() - start;
  };
  const changed = () => {
    if (!relaxed) return again();
    clearTimeout(timer);
    timer = setTimeout(again, 2 * cost);
  };
  const observer = new MutationObserver((records) => {
    if (records.some(isOwnChange)) changed();
  });
  observer.observe(container, WATCHED);
  for (const type of EVENTS) container.addEventListener(type, changed, true);
  // The page may size its text by the width of the window.
  const resized = () => {
    scaleSizes();
    changed();
  };
  win.addEventListener('resize', resized);

  return {
    at,
    relax: () => (relaxed = true),
    remove() {
      observer.disconnect();
      clearTimeout(timer);
      for (const type of EVENTS)
        container.removeEventListener(type, changed, true);
      win.removeEventListener('resize', resized);
      sheet.remove();
    },
  };
}

/** What can change how a cell looks without a change to its elements. */
const EVENTS =
  'load pointerover pointerout pointerdown pointerup focusin focusout input change transitionend animationend'.split(
    ' ',
  );

/** Every kind of change in a cell. */
export const WATCHED: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
  characterData: true,
};

/** Whether the component made the change, not `zoomText`. */
export function isOwnChange(record: MutationRecord): boolean {
  return record.attributeName !== ZOOM_MARK;
}

/** An element, or its `::before` or `::after`, and the lengths in its style. */
interface Look {
  el: Element;
  pseudo: string;
  /** Live: it changes when the root's font size is put back. */
  now: CSSStyleDeclaration;
  before: [name: string, value: string][];
}

function looks(container: HTMLElement, win: Window): Look[] {
  const out: Look[] = [];
  const els = [container, ...container.querySelectorAll('*')];
  // Only lengths follow a font size, and to read all 400 properties would
  // take seconds in a long table. But a container query in rem can change any.
  // The logical ones (`padding-inline-end`) only repeat the physical ones.
  const queried = (el: Element) =>
    !/^(normal|)$/.test(win.getComputedStyle(el).containerType ?? '');
  let any = els.some(queried);
  for (let el = container.parentElement; el && !any; el = el.parentElement)
    any = queried(el);
  const names = [...win.getComputedStyle(container)].filter(
    (name) => !/inline|block/.test(name) && (any || LENGTH.test(name)),
  );
  const moving = animated(container);
  for (const el of els)
    for (const pseudo of ['', '::before', '::after']) {
      const now = win.getComputedStyle(el, pseudo || undefined);
      const absent = pseudo && /^(none|normal|)$/.test(now.content);
      out.push({
        el,
        pseudo,
        now,
        before: (absent ? ['content'] : names)
          .filter((name) => !moving.get(el)?.has(name))
          .map((name) => [name, now.getPropertyValue(name)]),
      });
    }
  return out;
}

const LENGTH =
  /size|height|width|radius|spacing|indent|gap|basis|origin|position|shadow|offset|thickness|template|auto-(rows|columns)|^(margin|padding|top|right|bottom|left|transform|translate|filter|vertical-align|clip-path|shape|perspective|background-image|scroll-(margin|padding)|[rc]?[xy]?$)/;

/** What animations and transitions are changing in the cell. To hold it would stop them. */
function animated(container: HTMLElement): Map<Element, Set<string>> {
  const out = new Map<Element, Set<string>>();
  for (const { effect } of container.getAnimations?.({ subtree: true }) ?? []) {
    const { target } = effect as KeyframeEffect;
    if (!target) continue;
    const names = out.get(target) ?? new Set();
    for (const frame of (effect as KeyframeEffect).getKeyframes())
      for (const name of Object.keys(frame))
        names.add(name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
    out.set(target, names);
  }
  return out;
}

let nextMark = 1;

/** For each element, the rules without a selector that give it back what the larger root had changed. */
function differences(looks: Look[]): Map<Element, string> {
  const wanted = new Map<Element, string>();
  for (const { el, pseudo, now, before } of looks) {
    let css = '';
    for (const [name, value] of before)
      if (now.getPropertyValue(name) !== value)
        css += `${name}:${isLayout(name) ? exact(value) : value}!important;`;
    // The :not() only adds weight, to win over an !important of the component.
    if (css) css = `\n:not(#_#_#_)${pseudo}{${css}}`;
    wanted.set(el, (wanted.get(el) ?? '') + css);
  }
  return wanted;
}

/** Marks the elements and returns the rules for them. Those that need the same share a mark. */
function rules(
  wanted: Map<Element, string>,
  marks: Map<string, string>,
): string {
  const used = new Set<string>();
  for (const [el, css] of wanted) {
    if (!css) {
      el.removeAttribute(ZOOM_MARK);
      continue;
    }
    let mark = marks.get(css);
    if (!mark) marks.set(css, (mark = `${nextMark++}`));
    if (el.getAttribute(ZOOM_MARK) !== mark) el.setAttribute(ZOOM_MARK, mark);
    used.add(css.replace(/\n/g, `\n[${ZOOM_MARK}="${mark}"]`));
  }
  return [...used].join('');
}

const isLayout = (name: string) =>
  /width|height|top|right|bottom|left|gap|template/.test(name);

/**
 * Computed lengths are printed with six digits, but laid out in 1/64 px. Read
 * back as printed, a box can come out 1/64 px too narrow for its own text,
 * which then wraps.
 */
const exact = (value: string) =>
  value.replace(
    /[\d.]+(?=px)/g,
    (length) => `${Math.round(Number(length) * 64) / 64}`,
  );

const isTransition = (a: Animation): a is CSSTransition =>
  'transitionProperty' in a;

/** Whether a length in the cell is on its way to another. */
const inTransition = (container: HTMLElement) =>
  (container.getAnimations?.({ subtree: true }) ?? []).some(
    (a) => isTransition(a) && LENGTH.test(a.transitionProperty),
  );

/**
 * Remembers what is scrolled on the page, and returns what scrolls it back.
 * While the root is larger a box may hold all of its content, and loses its place.
 */
function scrolls(doc: Document): () => void {
  const all = (root: Document | ShadowRoot): Element[] =>
    [...root.querySelectorAll('*')].flatMap((el) =>
      el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el],
    );
  const places = all(doc)
    .filter((el) => el.scrollTop || el.scrollLeft)
    .map((el) => [el, el.scrollLeft, el.scrollTop] as const);
  return () => {
    for (const [el, left, top] of places)
      if (el.scrollLeft !== left || el.scrollTop !== top)
        el.scrollTo({ left, top, behavior: 'instant' });
  };
}

/**
 * Makes a change to the page's styles without the CSS transitions it would
 * set off, inside the cell and outside. One that was already running goes on.
 */
function quietly(doc: Document, change: () => void): void {
  const running = new Set(doc.getAnimations?.());
  change();
  // An element may inherit what its parent was moving to, so look again until
  // no new one starts.
  for (let i = 0; i < 50; i++) {
    const started = (doc.getAnimations?.() ?? []).filter(
      (a) => isTransition(a) && !running.has(a),
    );
    if (!started.length) return;
    for (const transition of started) transition.cancel();
  }
}
