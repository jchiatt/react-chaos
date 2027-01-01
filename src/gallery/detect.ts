import type { FindingKind, GalleryRect } from './types';

// Layout detectors: pure functions of the live DOM inside one cell's
// container. They need a real layout engine (a browser), not jsdom.
//
// Each one looks for breakage a person would call a bug without seeing a
// "before" picture: text cut off, text over text, content out of its column,
// an image that failed with nothing in its place. Decoration is left alone:
// only text counts for clipping and overlap, scroll containers are skipped,
// visually hidden elements are skipped, and `data-chaos-allow` opts out.

export interface Detected {
  kind: FindingKind;
  element: Element;
  detail: string;
  rule?: string;
  /** Overrides the element's box, as for an overlap between two elements. */
  box?: Box;
  /** Tells apart findings of one kind on one element, such as two different crashes. */
  fingerprint?: string;
  /** Where to look for the text that has to do with it, in turn. */
  texts?: () => string[][];
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Sub-pixel rounding allowance, in CSS pixels. */
const TOLERANCE = 1;

/** Runs every layout detector over the container's descendants. */
export function detectLayout(container: HTMLElement): Detected[] {
  const ctx = new Context(container);
  return [
    ...detectClipping(ctx),
    ...detectOverflow(ctx),
    ...detectEscapes(ctx),
    ...detectOverlap(ctx),
    ...detectBrokenImages(ctx),
  ];
}

/** Shared, cached reads of one container's layout. */
class Context {
  readonly win: Window;
  readonly elements: Element[];
  readonly texts: TextRun[] = [];
  private styles = new Map<Element, CSSStyleDeclaration>();
  private hidden = new Map<Element, boolean>();

  constructor(readonly container: HTMLElement) {
    this.win = container.ownerDocument.defaultView ?? window;
    this.elements = Array.from(container.querySelectorAll('*'));
    const walker = container.ownerDocument.createTreeWalker(container, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node as Text;
      const owner = text.parentElement;
      if (!owner || !text.data.trim()) continue;
      if (owner.closest('script, style, noscript, template')) continue;
      if (this.isHidden(owner)) continue;
      const range = container.ownerDocument.createRange();
      range.selectNodeContents(text);
      const rects = Array.from(range.getClientRects())
        .filter((r) => r.width > 0.5 && r.height > 0.5)
        .map(toBox);
      if (rects.length) this.texts.push({ node: text, owner, rects });
    }
  }

  style(el: Element): CSSStyleDeclaration {
    let cs = this.styles.get(el);
    if (!cs) this.styles.set(el, (cs = this.win.getComputedStyle(el)));
    return cs;
  }

  /** `display: none`, invisible, transparent, or visually hidden (a 1 px clipped box) up to the container. */
  isHidden(el: Element): boolean {
    const cached = this.hidden.get(el);
    if (cached !== undefined) return cached;
    let result = false;
    const cs = this.style(el);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      cs.visibility === 'collapse' ||
      cs.opacity === '0'
    )
      result = true;
    else if (isVisuallyHidden(el, cs)) result = true;
    else if (
      el !== this.container &&
      el.parentElement &&
      el.parentElement !== this.container
    )
      result = this.isHidden(el.parentElement);
    this.hidden.set(el, result);
    return result;
  }

  /** True when `data-chaos-allow` on the element or an ancestor in the cell allows `kind`. */
  allows(el: Element, kind: FindingKind): boolean {
    return allows(this.container, el, kind);
  }

  /** Ancestors strictly between `el` and the container. */
  ancestors(el: Element): Element[] {
    const out: Element[] = [];
    for (
      let node = el.parentElement;
      node && node !== this.container;
      node = node.parentElement
    )
      out.push(node);
    return out;
  }

  clips(el: Element): { x: boolean; y: boolean } {
    const cs = this.style(el);
    return { x: cs.overflowX !== 'visible', y: cs.overflowY !== 'visible' };
  }

  isScroller(el: Element): boolean {
    const cs = this.style(el);
    return /auto|scroll/.test(cs.overflowX) || /auto|scroll/.test(cs.overflowY);
  }

  isOutOfFlow(el: Element): boolean {
    const position = this.style(el).position;
    return position === 'absolute' || position === 'fixed';
  }

  /**
   * The text in `el`, as lists to look through in turn: `cut`, the part of it
   * that is known not to fit, then all of it. The widest line comes first,
   * since that is what makes a table or a label wide.
   */
  textIn(el: Element, cut: TextRun[] = []): string[][] {
    const width = (run: TextRun) =>
      Math.max(...run.rects.map((r) => r.right - r.left));
    return [cut, this.texts.filter((run) => el.contains(run.node))].map(
      (runs) =>
        [...runs]
          .sort((a, b) => width(b) - width(a))
          .map((run) => run.node.data),
    );
  }

  /** `box` cut down by every clipping element in `chain` (innermost first). */
  visible(box: Box, chain: Element[]): Box | undefined {
    let out = box;
    for (const el of chain) {
      const { x, y } = this.clips(el);
      if (!x && !y) continue;
      const pad = paddingBox(el);
      out = {
        left: x ? Math.max(out.left, pad.left) : out.left,
        right: x ? Math.min(out.right, pad.right) : out.right,
        top: y ? Math.max(out.top, pad.top) : out.top,
        bottom: y ? Math.min(out.bottom, pad.bottom) : out.bottom,
      };
      if (out.right - out.left <= 0.5 || out.bottom - out.top <= 0.5)
        return undefined;
    }
    return out;
  }
}

interface TextRun {
  node: Text;
  owner: Element;
  rects: Box[];
}

/**
 * `clipped`: an `overflow: hidden | clip` element whose content overflows it
 * and cuts off text. `truncated`: the same with an ellipsis or a line clamp,
 * when no `title`, `aria-label` or `aria-describedby` offers the full text.
 */
function detectClipping(ctx: Context): Detected[] {
  const out: Detected[] = [];
  for (const el of ctx.elements) {
    if (ctx.isHidden(el)) continue;
    const cs = ctx.style(el);
    const clipX = /hidden|clip/.test(cs.overflowX);
    const clipY = /hidden|clip/.test(cs.overflowY);
    if (!clipX && !clipY) continue;
    const overX = clipX && el.scrollWidth > el.clientWidth + TOLERANCE;
    const overY = clipY && el.scrollHeight > el.clientHeight + TOLERANCE;
    if (!overX && !overY) continue;

    // Only text counts: overflow from a positioned decoration is not a cut.
    const pad = paddingBox(el);
    const cut = ctx.texts.filter((run) => {
      if (!el.contains(run.node)) return false;
      const between = ctx
        .ancestors(run.owner)
        .filter((a) => el.contains(a) && a !== el);
      const chain = run.owner === el ? [] : [run.owner, ...between];
      if (chain.some((a) => ctx.isScroller(a))) return false;
      return run.rects.some((rect) => {
        const box = ctx.visible(rect, chain);
        if (!box) return false;
        const slack = Math.max(2, (rect.bottom - rect.top) * 0.25);
        return (
          (overX &&
            (box.right > pad.right + TOLERANCE ||
              box.left < pad.left - TOLERANCE)) ||
          (overY &&
            (box.bottom > pad.bottom + slack || box.top < pad.top - slack))
        );
      });
    });
    if (!cut.length) continue;

    const clamp = cs.getPropertyValue('-webkit-line-clamp');
    const ellipsis =
      (overX && cs.textOverflow === 'ellipsis') ||
      (overY && clamp !== '' && clamp !== 'none');
    if (ellipsis) {
      if (!ctx.allows(el, 'truncated') && !offersFullText(el, ctx.container)) {
        out.push({
          kind: 'truncated',
          element: el,
          detail: `“${snippet(el.textContent ?? '')}” is cut short, and no title, aria-label or description has the full text`,
        });
      }
      continue;
    }
    if (ctx.allows(el, 'clipped')) continue;
    out.push({
      kind: 'clipped',
      element: el,
      detail: `text needs ${el.scrollWidth}×${el.scrollHeight}, has ${el.clientWidth}×${el.clientHeight}`,
      texts: () => ctx.textIn(el, cut),
    });
  }
  return out;
}

/**
 * `overflow`: text that spills out of the painted box it sits in (one with a
 * background, border or shadow) while nothing clips it: a label sticking out
 * of its badge or button.
 */
function detectOverflow(ctx: Context): Detected[] {
  const out: Detected[] = [];
  /** The text that spills, for each box already reported. */
  const reported = new Map<Element, TextRun[]>();
  for (const run of ctx.texts) {
    let box: Element | undefined;
    for (const el of [run.owner, ...ctx.ancestors(run.owner)]) {
      if (ctx.clips(el).x || ctx.clips(el).y) break; // clipping is `clipped`'s job
      if (isPainted(ctx.style(el))) {
        box = el;
        break;
      }
      if (ctx.isOutOfFlow(el)) break; // positioned text is meant to sit outside
    }
    if (!box || ctx.allows(box, 'overflow')) continue;
    const edge = toBox(box.getBoundingClientRect());
    const spill = Math.max(
      ...run.rects.map((r) =>
        Math.max(
          r.right - edge.right,
          edge.left - r.left,
          r.bottom - edge.bottom - Math.max(2, (r.bottom - r.top) * 0.25),
          edge.top - r.top - Math.max(2, (r.bottom - r.top) * 0.25),
        ),
      ),
    );
    if (spill <= TOLERANCE) continue;
    const spilled = reported.get(box) ?? [];
    spilled.push(run);
    if (!reported.has(box)) {
      const element = box;
      reported.set(box, spilled);
      out.push({
        kind: 'overflow',
        element,
        detail: `text spills ${Math.round(spill)}px out of its box`,
        texts: () => ctx.textIn(element, spilled),
      });
    }
  }
  return out;
}

/**
 * `escapes-container`: in-flow content wider than the container, poking out
 * of its left or right side (or above it), as a table does on a phone.
 * Positioned elements and anything inside a scroll container are skipped.
 */
function detectEscapes(ctx: Context): Detected[] {
  const frame = toBox(ctx.container.getBoundingClientRect());
  const found = new Map<Element, number>();
  const consider = (el: Element, box: Box, chain: Element[]) => {
    if (chain.some((a) => ctx.isScroller(a) || ctx.isOutOfFlow(a))) return;
    const shown = ctx.visible(box, chain);
    if (!shown) return;
    const by = Math.max(
      shown.right - frame.right,
      frame.left - shown.left,
      frame.top - shown.top,
    );
    if (by > TOLERANCE) found.set(el, Math.max(found.get(el) ?? 0, by));
  };
  for (const el of ctx.elements) {
    if (ctx.isHidden(el) || ctx.isOutOfFlow(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    consider(el, toBox(rect), ctx.ancestors(el));
  }
  for (const run of ctx.texts) {
    if (ctx.isOutOfFlow(run.owner)) continue;
    const chain = [run.owner, ...ctx.ancestors(run.owner)];
    for (const rect of run.rects) consider(run.owner, rect, chain);
  }
  const out: Detected[] = [];
  for (const [el, by] of found) {
    if (ctx.ancestors(el).some((a) => found.has(a))) continue; // report the outermost
    if (ctx.allows(el, 'escapes-container')) continue;
    out.push({
      kind: 'escapes-container',
      element: el,
      detail: `pokes ${Math.round(by)}px out of the ${Math.round(frame.right - frame.left)}px container`,
      texts: () => ctx.textIn(el),
    });
  }
  return out;
}

/** `overlap`: text drawn over other text, as when a positioned label covers a wrapped title. */
function detectOverlap(ctx: Context): Detected[] {
  interface Piece {
    owner: Element;
    box: Box;
    text: Text;
  }
  const pieces: Piece[] = [];
  for (const run of ctx.texts) {
    const chain = [run.owner, ...ctx.ancestors(run.owner)];
    for (const rect of run.rects) {
      const box = ctx.visible(rect, chain);
      if (box) pieces.push({ owner: run.owner, box, text: run.node });
    }
  }
  pieces.sort((a, b) => a.box.top - b.box.top);
  const out: Detected[] = [];
  const pairs = new Set<string>();
  const ids = new Map<Element, number>();
  const idOf = (el: Element) => {
    if (!ids.has(el)) ids.set(el, ids.size);
    return ids.get(el)!;
  };
  for (let i = 0; i < pieces.length; i++) {
    const a = pieces[i]!;
    for (let j = i + 1; j < pieces.length; j++) {
      const b = pieces[j]!;
      if (b.box.top >= a.box.bottom) break;
      if (a.owner === b.owner || a.text === b.text) continue;
      const w =
        Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const h =
        Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      const minH = Math.min(a.box.bottom - a.box.top, b.box.bottom - b.box.top);
      if (w <= 2 || h <= Math.max(2, minH * 0.3)) continue;
      // Report on whichever is later in the document: usually the one drawn on top.
      const [under, over] =
        a.owner.compareDocumentPosition(b.owner) & 4 ? [a, b] : [b, a];
      const key = `${idOf(under.owner)}>${idOf(over.owner)}`;
      if (pairs.has(key)) continue;
      pairs.add(key);
      // An opaque popup (a tooltip, a menu) over the page hides what is
      // under it on purpose; text colliding inside one popup still counts.
      const popup = popupOf(ctx, over.owner);
      if (popup && !popup.contains(under.owner)) continue;
      if (
        ctx.allows(over.owner, 'overlap') ||
        ctx.allows(under.owner, 'overlap')
      )
        continue;
      out.push({
        kind: 'overlap',
        element: over.owner,
        detail: `“${snippet(over.text.data)}” is drawn over “${snippet(under.text.data)}”`,
        box: {
          left: Math.min(a.box.left, b.box.left),
          top: Math.min(a.box.top, b.box.top),
          right: Math.max(a.box.right, b.box.right),
          bottom: Math.max(a.box.bottom, b.box.bottom),
        },
      });
    }
  }
  return out;
}

/**
 * `broken-image`: an `<img>` that failed (or has no source) and is still on
 * screen, with nothing in its place. Hiding it, removing it, or showing text
 * through a transparent (`alt=""`) image counts as a fallback.
 */
function detectBrokenImages(ctx: Context): Detected[] {
  const out: Detected[] = [];
  for (const el of ctx.elements) {
    if (el.tagName !== 'IMG' || ctx.isHidden(el)) continue;
    const img = el as HTMLImageElement;
    if (!img.complete || img.naturalWidth > 0) continue;
    const box = toBox(img.getBoundingClientRect());
    if (box.right - box.left < 1 || box.bottom - box.top < 1) continue;
    if (ctx.allows(img, 'broken-image')) continue;
    const alt = img.getAttribute('alt');
    if (alt === '') {
      const covered = ctx.texts.some((run) =>
        run.rects.some((r) => intersection(r, box) > 0.5 * area(r)),
      );
      if (covered) continue;
    }
    const src = img.getAttribute('src');
    out.push({
      kind: 'broken-image',
      element: img,
      detail: `${src ? 'the image failed to load' : 'the image has no source'} and nothing replaced it${
        alt ? ` (the browser shows its alt “${snippet(alt)}”)` : ''
      }`,
      texts: () => [src ? [src] : []],
    });
  }
  return out;
}

function offersFullText(el: Element, container: Element): boolean {
  const full = normalize(el.textContent ?? '');
  if (!full) return true;
  // Ids resolve inside the measured cell only: in a live grid, a neighbouring
  // cell renders the same component with the same ids.
  const byId = (id: string) =>
    container.querySelector(`#${cssEscape(id)}`)?.textContent ?? null;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const offered = [
      node.getAttribute('title'),
      node.getAttribute('aria-label'),
    ];
    // A description or label counts only if its text holds the full text.
    for (const name of ['aria-describedby', 'aria-labelledby'])
      for (const id of (node.getAttribute(name) ?? '').split(/\s+/))
        if (id) offered.push(byId(id));
    if (offered.some((value) => value && normalize(value).includes(full)))
      return true;
    if (node === container) break;
  }
  return false;
}

const POPUP_ROLE = /^(tooltip|dialog|alertdialog|menu|listbox)$/;

/**
 * The nearest opaque popup around `el`: a tooltip, dialog, menu or listbox
 * role, a `popover` or a `<dialog>`, with an opaque background. A positioned
 * button over a message is not a popup: covering the text there is the bug.
 */
function popupOf(ctx: Context, el: Element): Element | undefined {
  for (const node of [el, ...ctx.ancestors(el)]) {
    const isPopup =
      POPUP_ROLE.test(node.getAttribute('role') ?? '') ||
      node.hasAttribute('popover') ||
      node.tagName === 'DIALOG';
    if (!isPopup) continue;
    const cs = ctx.style(node);
    if (alpha(cs.backgroundColor) >= 1 || cs.backgroundImage !== 'none')
      return node;
  }
  return undefined;
}

function isVisuallyHidden(el: Element, cs: CSSStyleDeclaration): boolean {
  if (cs.position !== 'absolute' && cs.position !== 'fixed') return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 1 && rect.height <= 1) return true;
  const clip = cs.clip.replace(/\s/g, '');
  if (
    /^rect\(0(px)?,0(px)?,0(px)?,0(px)?\)$/.test(clip) ||
    /^rect\(0(px)?0(px)?0(px)?0(px)?\)$/.test(clip)
  )
    return true;
  return /inset\((50|100)%\)/.test(cs.clipPath);
}

function isPainted(cs: CSSStyleDeclaration): boolean {
  if (alpha(cs.backgroundColor) > 0 || cs.backgroundImage !== 'none')
    return true;
  if (cs.boxShadow !== 'none') return true;
  return (['Top', 'Right', 'Bottom', 'Left'] as const).some(
    (side) =>
      parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) >
        0 &&
      cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none' &&
      alpha(cs.getPropertyValue(`border-${side.toLowerCase()}-color`)) > 0,
  );
}

function alpha(color: string): number {
  if (!color || color === 'transparent') return 0;
  const match = /rgba?\(([^)]+)\)/.exec(color);
  if (!match) return 1;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean);
  return parts.length >= 4 ? parseFloat(parts[3]!) : 1;
}

/** The padding box: the area an overflowing element clips to. */
function paddingBox(el: Element): Box {
  // clientWidth and friends are in the element's own layout units; the
  // rects are rendered (after transforms and zoom). Scale them to match.
  const rect = el.getBoundingClientRect();
  const { offsetWidth, offsetHeight } = el as HTMLElement;
  const sx = offsetWidth ? rect.width / offsetWidth : 1;
  const sy = offsetHeight ? rect.height / offsetHeight : 1;
  const left = rect.left + el.clientLeft * sx;
  const top = rect.top + el.clientTop * sy;
  return {
    left,
    top,
    right: left + el.clientWidth * sx,
    bottom: top + el.clientHeight * sy,
  };
}

function toBox(rect: DOMRect | DOMRectReadOnly): Box {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
  };
}

function area(box: Box): number {
  return Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
}

function intersection(a: Box, b: Box): number {
  return area({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  });
}

export function normalize(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function snippet(text: string, max = 28): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat;
}

/** A box relative to the container, rounded to whole pixels. */
export function relativeRect(
  container: Element,
  element: Element,
  box?: Box,
): GalleryRect {
  const frame = container.getBoundingClientRect();
  const r = box ?? toBox(element.getBoundingClientRect());
  return {
    x: Math.round(r.left - frame.left),
    y: Math.round(r.top - frame.top),
    width: Math.round(r.right - r.left),
    height: Math.round(r.bottom - r.top),
  };
}

/**
 * How far the cell is drawn outside each side of its container: whatever is in
 * sight, meant or not. Something parked far off the page is not in sight.
 */
export function sticksOut(container: HTMLElement): Box {
  const frame = toBox(container.getBoundingClientRect());
  const out = { left: 0, top: 0, right: 0, bottom: 0 };
  if (frame.right === frame.left) return out; // no layout, as in jsdom
  const ctx = new Context(container);
  const add = (box: Box, chain: Element[]) => {
    const seen = ctx.visible(box, chain);
    if (
      !seen ||
      seen.right < frame.left - 1000 ||
      seen.bottom < frame.top - 1000
    )
      return;
    out.top = Math.max(out.top, Math.ceil(frame.top - seen.top));
    out.right = Math.max(out.right, Math.ceil(seen.right - frame.right));
    out.bottom = Math.max(out.bottom, Math.ceil(seen.bottom - frame.bottom));
    out.left = Math.max(out.left, Math.ceil(frame.left - seen.left));
  };
  for (const el of ctx.elements)
    if (!ctx.isHidden(el))
      add(toBox(el.getBoundingClientRect()), ctx.ancestors(el));
  for (const run of ctx.texts)
    for (const rect of run.rects)
      add(rect, [run.owner, ...ctx.ancestors(run.owner)]);
  return out;
}

/** Whether an id is one from useId (":r0:", "«r0»", "_r_0_"), or may be, by its look. */
export const looksMadeUp = (id: string) => /[:«»\d]|_r_/.test(id);

/**
 * A short selector for `el`, unique within the container where it can be.
 * An id that `uses` turns down is left out.
 */
export function selectorOf(
  container: Element,
  el: Element,
  uses: (id: string) => boolean = () => true,
): string {
  if (el === container) return ':scope';
  const parts: string[] = [];
  for (
    let node: Element | null = el;
    node && node !== container;
    node = node.parentElement
  ) {
    let part = node.tagName.toLowerCase();
    // An id that is made up differs from cell to cell, so only hand-written
    // ids are used: they must match across conditions.
    if (node.id && !looksMadeUp(node.id) && uses(node.id))
      part += `#${cssEscape(node.id)}`;
    else {
      const classes = Array.from(node.classList).slice(0, 2);
      if (classes.length)
        part += classes.map((c) => `.${cssEscape(c)}`).join('');
    }
    parts.unshift(part);
    const selector = parts.join(' > ');
    let matches: number;
    try {
      matches = container.querySelectorAll(selector).length;
    } catch {
      matches = 2;
    }
    if (matches === 1 || parts.length === 3) {
      if (matches > 1 && node.parentElement) {
        const same = Array.from(node.parentElement.children).filter(
          (c) => c.tagName === node!.tagName,
        );
        if (same.length > 1)
          parts[0] += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      break;
    }
  }
  return parts.join(' > ');
}

export function cssEscape(text: string): string {
  return typeof CSS !== 'undefined' && CSS.escape
    ? CSS.escape(text)
    : text.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}

/** Each visible piece of text and its computed font size, in document order. */
export function textSizes(
  container: HTMLElement,
): { text: string; size: number }[] {
  const ctx = new Context(container);
  return ctx.texts.map((run) => ({
    text: snippet(run.node.data, 20),
    size: parseFloat(ctx.style(run.owner).fontSize) || 0,
  }));
}

/**
 * What a person can actually see or hear: the text of rendered text runs,
 * and user-facing attributes and form values of rendered elements. The `alt`
 * of an element in `withoutAlt` is left out.
 */
export function visibleEvidence(
  container: HTMLElement,
  withoutAlt?: Set<Element>,
): {
  text: string;
  spaced: string;
  /** Each text run by itself. */
  pieces: string[];
  /** Whether there is any text or drawing to look at. An <img> may be blank. */
  drawn: boolean;
  attributes: string[];
  elements: Element[];
} {
  const ctx = new Context(container);
  const pieces = ctx.texts.map((run) => run.node.data);
  const attributes: string[] = [];
  const elements = ctx.elements.filter((el) => !ctx.isHidden(el));
  for (const el of elements) {
    for (const name of ['title', 'aria-label', 'alt', 'placeholder']) {
      const value = el.getAttribute(name);
      if (name === 'alt' && withoutAlt?.has(el)) continue;
      if (value) attributes.push(normalize(value));
    }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      attributes.push(normalize((el as HTMLInputElement).value));
  }
  return {
    text: normalize(pieces.join('')),
    spaced: normalize(pieces.join(' ')),
    pieces: pieces.map(normalize),
    drawn:
      pieces.length > 0 || elements.some((el) => isShape(el, ctx.style(el))),
    attributes,
    elements,
  };
}

/**
 * What CSS draws before and after the elements, where it has any words, such
 * as a badge. It is the `content` as the browser prints it, to be compared
 * whole: which part of it is to be seen is not always plain.
 */
export function generatedTexts(container: HTMLElement): string[] {
  const ctx = new Context(container);
  return ctx.elements
    .filter((el) => !ctx.isHidden(el))
    .flatMap((el) =>
      ['::before', '::after'].flatMap((pseudo) => {
        const cs = ctx.win.getComputedStyle(el, pseudo);
        const hidden =
          cs.display === 'none' ||
          cs.visibility !== 'visible' ||
          cs.opacity === '0';
        const strings = cs.content
          .replace(/url\("(\\.|[^"\\])*"\)/g, '')
          .matchAll(/"((?:\\.|[^"\\])*)"/g);
        return !hidden && Array.from(strings).some(([, text]) => text!.trim())
          ? [cs.content]
          : [];
      }),
    );
}

/** A part of an SVG that is painted. */
function isShape(el: Element, cs: CSSStyleDeclaration): boolean {
  if (!/^(path|circle|ellipse|rect|polygon|polyline|use)$/.test(el.tagName))
    return false;
  if (!area(toBox(el.getBoundingClientRect()))) return false;
  return (['fill', 'stroke'] as const).some((paint) => {
    const color = cs.getPropertyValue(paint);
    return (
      color !== 'none' &&
      alpha(color) > 0 &&
      cs.getPropertyValue(`${paint}-opacity`) !== '0'
    );
  });
}

/** True when `data-chaos-allow` on `el` or an ancestor up to `container` allows `kind`. */
export function allows(
  container: HTMLElement,
  el: Element,
  kind: FindingKind,
): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const allow = node.getAttribute('data-chaos-allow');
    if (
      allow !== null &&
      (allow.trim() === '' || allow.split(/\s+/).includes(kind))
    )
      return true;
    if (node === container) break;
  }
  return false;
}
