import type { ComponentType, ReactNode } from 'react';

/**
 * A hostile condition each case is rendered under.
 * - `base`: the case's own props, unchanged. Breakage here is a bug before
 *   any chaos, and every other column is compared with it.
 * - `long-text`: each text slot at least three times as long, from real
 *   translations and names.
 * - `unbreakable`: a compound word, an email or a hash, with no break.
 * - `pseudo`: pseudo-localized: accented, vowels doubled, bracketed.
 * - `emoji`: multi-code-point emoji around the text.
 * - `rtl`: right-to-left text in a `dir="rtl"` container.
 *
 * These five also replace the text in a data slot's rows, apart from ids,
 * addresses, dates and the fields that a case names in `keep`.
 * - `empty`: `''` for text, `[]` for data, no image.
 * - `null-data`: each field of a data slot's rows `null` in at least one row;
 *   ids are kept.
 * - `huge-data`: 500 rows in every data slot.
 * - `img-404`: every image slot points at an image that fails to load.
 * - `narrow`: the container at half its width, at most 320 px.
 * - `font-200`: the font size of the page's root and of the container doubled,
 *   as for a reader who has set a larger font in the browser. Text sized in
 *   `rem`, `em` or `%` grows; text in `px` does not, there or here, and the
 *   cell then says so instead of passing.
 */
export type ConditionId =
  | 'base'
  | 'long-text'
  | 'unbreakable'
  | 'pseudo'
  | 'emoji'
  | 'rtl'
  | 'empty'
  | 'null-data'
  | 'huge-data'
  | 'img-404'
  | 'narrow'
  | 'font-200';

/**
 * What broke.
 * - `clipped`: an element with `overflow: hidden` or `clip` cuts off text.
 * - `truncated`: an ellipsis (or JavaScript) cut the text, and no `title`,
 *   `aria-label` or referenced description holds the full text.
 * - `overflow`: text spills out of the box (background or border) it sits in.
 * - `escapes-container`: content pokes out of the container's sides.
 * - `overlap`: two pieces of text are drawn over each other.
 * - `broken-image`: an image failed to load and is still shown, with no
 *   fallback in its place.
 * - `crash`: rendering threw; the gallery's boundary caught it.
 * - `console-error`: something called `console.error` while the cell mounted
 *   (its first, synchronous render and effects).
 * - `axe`: an axe-core violation inside the cell (pass `axe` to turn on).
 */
export type FindingKind =
  | 'clipped'
  | 'truncated'
  | 'overflow'
  | 'escapes-container'
  | 'overlap'
  | 'broken-image'
  | 'crash'
  | 'console-error'
  | 'axe';

/** A box relative to the cell's container, in CSS pixels. */
export interface GalleryRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GalleryFinding {
  case: string;
  condition: ConditionId;
  kind: FindingKind;
  /** A short CSS selector for the element, relative to the cell. */
  selector: string;
  rect: GalleryRect;
  /** What is wrong, in a sentence fragment: "text needs 176×32, has 116×32". */
  detail: string;
  /** The axe rule id, for `axe` findings. */
  rule?: string;
  /**
   * What the case's rows have to do with it, as the report prints it: the text
   * from them that is in the element or the error, `in it: "…" (rows[].title)`,
   * or for a crash without any, what the condition put in them,
   * `rows[0]: title, status = null`.
   */
  rows?: string;
  /**
   * The same finding (kind, rule and element) is in this case's `base` cell,
   * so it is a bug of the component, not of this condition. Counted once.
   */
  inBase: boolean;
  /** A query string that opens this cell alone in `<Gallery>`. */
  replay: string;
}

/**
 * - `clean`: rendered, every slot was reached, and nothing broke.
 * - `broken`: at least one finding.
 * - `unreached`: nothing broke, but the hostile values never reached the
 *   screen, or the cell did not settle in time (see `unreached`), so the
 *   cell proves nothing. Never a pass.
 * - `n/a`: the condition changes nothing for this case (a text condition
 *   with no text slots), so the cell was not rendered.
 */
export type CellStatus = 'clean' | 'broken' | 'unreached' | 'n/a';

export interface GalleryCell {
  case: string;
  condition: ConditionId;
  status: CellStatus;
  /** The container's width in CSS pixels. */
  width: number;
  findings: GalleryFinding[];
  /** Why the cell, or part of it, proves nothing: slots whose value never rendered, text that did not scale. */
  unreached: string[];
  /** The value each text and image slot got, for the report (data slots are summarized). */
  values: Record<string, string>;
  /** The thrown error's message and stack, when the cell crashed. */
  error?: string;
  /**
   * What to do if a crash or a broken image is not the component's fault: a
   * condition replaced text in its rows, and `keep` names none of that yet.
   * One sentence on each line.
   */
  hint?: string;
  replay: string;
}

export interface GalleryReport {
  /** True only when every rendered cell is clean: no findings, nothing unreached, no problems. */
  ok: boolean;
  seed: string;
  conditions: ConditionId[];
  cases: { id: string; name: string }[];
  /** One per case and condition, case by case, conditions in order. */
  cells: GalleryCell[];
  /** Every finding not already in its case's base cell, in cell order. */
  findings: GalleryFinding[];
  /** Problems with the gallery itself, such as a slot whose base value is not a string. */
  problems: string[];
  summary: {
    cases: number;
    cells: number;
    clean: number;
    broken: number;
    unreached: number;
    notApplicable: number;
    /** Distinct findings: those also in the base cell are counted there only. */
    findings: number;
  };
}

/** One component under test, made by `defineCase` or `fromStories`. */
export interface GalleryCase {
  /** Unique in the gallery; used in replay links. */
  id: string;
  name: string;
  component: ComponentType<any>;
  /** The props that render it normally. */
  base: Record<string, unknown>;
  /** Props that hold user-visible text. */
  text: string[];
  /** Props that hold an image URL. */
  images: string[];
  /** Props that hold an array of rows. */
  data: string[];
  /** Fields of those rows whose text is left as it is. */
  keep?: string[];
  /** The container's width in CSS pixels. */
  width: number;
  /** Conditions to leave out for this case. */
  skip: ConditionId[];
}

/** Anything with axe-core's `run`, such as `import axe from 'axe-core'`. */
export interface AxeLike {
  run(
    context: Element,
    options: Record<string, unknown>,
  ): Promise<{
    violations: {
      id: string;
      help: string;
      impact?: string | null;
      nodes: { element?: Element; target: unknown }[];
    }[];
  }>;
}

export interface CellInfo {
  case: string;
  condition: ConditionId;
}

export interface GalleryOptions {
  /** The same seed renders the same content; a new one rolls new strings. Default `'react-chaos'`. */
  seed?: string | undefined;
  /** Conditions to render, in order. Default: all of them. `base` always runs, first. */
  conditions?: readonly ConditionId[] | undefined;
  /**
   * axe-core, to report accessibility violations per cell:
   * `import axe from 'axe-core'`. Off when not given.
   */
  axe?: AxeLike | undefined;
  /**
   * Options for `axe.run`. By default only the WCAG 2.x A and AA rules run,
   * so page-level best practices (landmarks, heading order) stay quiet.
   */
  axeOptions?: Record<string, unknown> | undefined;
  /** Wraps every cell, for providers and themes. */
  wrap?: ((node: ReactNode, cell: CellInfo) => ReactNode) | undefined;
  /** Where cells are mounted, one at a time. Default: a new element at the end of `document.body`. */
  container?: HTMLElement | undefined;
  /** How long nothing may change before a cell counts as settled. Default 50. */
  quietMs?: number | undefined;
  /** The longest a cell may take to settle. Default 2000. */
  timeoutMs?: number | undefined;
  /** Called after each cell, for progress. */
  onCell?: ((cell: GalleryCell) => void) | undefined;
  /** Stops the run between cells. */
  signal?: AbortSignal | undefined;
}
