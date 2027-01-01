import type { ComponentType } from 'react';
import type { ConditionId, GalleryCase } from './types';

type StringKey<P> = Extract<keyof P, string>;
/** Infers `P` from the component alone, so `base` cannot narrow it (TypeScript's `NoInfer`, for older compilers). */
type NoInfer<T> = [T][T extends unknown ? 0 : never];
/** The names of the fields in the rows of a prop, or any name when the rows' type does not say. */
type RowField<T> =
  T extends Iterable<infer Row>
    ? unknown extends Row
      ? string
      : Row extends object
        ? [keyof Row] extends [never]
          ? string
          : StringKey<Row>
        : never
    : never;

export interface CaseSpec<P> {
  /** The props that render the component normally. */
  base: P;
  /**
   * Unique in the gallery. Default: the component's name in kebab case. Give
   * one where the gallery is in a production build, which shortens that name.
   */
  id?: string | undefined;
  /** Default: the component's display name. */
  name?: string | undefined;
  /** Props that hold user-visible text and get hostile strings. */
  text?: readonly StringKey<P>[] | undefined;
  /** Props that hold an image URL and get one that fails. */
  images?: readonly StringKey<P>[] | undefined;
  /** Props that hold an array of rows: empty, fields null, 500 rows, and hostile strings for their text. */
  data?: readonly StringKey<P>[] | undefined;
  /**
   * Fields of those rows that hold a code or a number and not words, such as
   * `['status', 'currency']`: no condition writes other text in them. Ids,
   * fields named like a URL, and ISO dates need no naming. `null-data` still
   * sets a field named here to `null`.
   */
  keep?: readonly RowField<P[keyof P]>[] | undefined;
  /** The container's width in CSS pixels. Default 320. */
  width?: number | undefined;
  /** Conditions that make no sense for this case. */
  skip?: readonly ConditionId[] | undefined;
}

/**
 * Declares one component for the gallery: its normal props and which of them
 * hostile content goes into. Slots are named, not inferred from types, because
 * a type cannot tell a visible label from a `className`.
 *
 * ```tsx
 * defineCase(Button, { base: { children: 'Save' }, text: ['children'] })
 * ```
 */
export function defineCase<P extends object = any>(
  component: ComponentType<P>,
  spec: CaseSpec<NoInfer<P>>,
): GalleryCase {
  const name = spec.name ?? displayName(component);
  return {
    id: spec.id ?? kebab(name),
    name,
    component: component as ComponentType<any>,
    base: { ...(spec.base as Record<string, unknown>) },
    text: [...(spec.text ?? [])],
    images: [...(spec.images ?? [])],
    data: [...(spec.data ?? [])],
    keep: [...(spec.keep ?? [])],
    width: spec.width ?? 320,
    skip: [...(spec.skip ?? [])],
  };
}

/** Per-story settings, read from `parameters.chaos.gallery` or passed to `fromStories`. */
export interface StorySlots {
  text?: readonly string[] | undefined;
  images?: readonly string[] | undefined;
  data?: readonly string[] | undefined;
  /** Fields of the rows in `data` that hold a code or a number, such as `['status']`: their text is left as it is. */
  keep?: readonly string[] | undefined;
  width?: number | undefined;
  skip?: readonly ConditionId[] | undefined;
  /** Leaves the story out of the gallery. */
  exclude?: boolean | undefined;
}

/** A composed story: a component with `args`, as `composeStories` returns. */
export type StoryLike = ComponentType<any> & {
  args?: Record<string, unknown>;
  id?: string;
  storyName?: string;
  parameters?: { chaos?: { gallery?: StorySlots } };
};

/**
 * Turns composed stories into cases, so a Storybook team needs no second list:
 * `fromStories(composeStories(stories))`. It needs nothing from Storybook.
 *
 * Unless a story says otherwise (in `parameters.chaos.gallery`, or `options`
 * here), every string arg that reads like text is a text slot, every array
 * arg is a data slot, and string args named like images (`src`, `avatarUrl`)
 * holding a URL are image slots. Args such as `className`, `href`, `id` and
 * `variant: 'primary'` are left alone.
 */
export function fromStories(
  stories: Record<string, unknown>,
  options: StorySlots & { prefix?: string | undefined } = {},
): GalleryCase[] {
  const cases: GalleryCase[] = [];
  for (const [exportName, value] of Object.entries(stories)) {
    if (!isComponent(value)) continue;
    const story = value as StoryLike;
    const own = story.parameters?.chaos?.gallery ?? {};
    if (own.exclude ?? options.exclude) continue;
    const args = { ...(story.args ?? {}) };
    const inferred = inferSlots(args);
    const name = story.storyName ?? exportName;
    cases.push({
      id: (options.prefix ?? '') + (story.id ?? kebab(exportName)),
      name,
      component: story,
      base: args,
      text: [...(own.text ?? options.text ?? inferred.text)],
      images: [...(own.images ?? options.images ?? inferred.images)],
      data: [...(own.data ?? options.data ?? inferred.data)],
      keep: [...(own.keep ?? options.keep ?? [])],
      width: own.width ?? options.width ?? 320,
      skip: [...(own.skip ?? options.skip ?? [])],
    });
  }
  return cases;
}

const IMAGE_KEY =
  /(src|image|img|avatar|photo|picture|thumbnail|logo|cover)(url)?$/i;
const IMAGE_VALUE =
  /^(https?:|data:image\/|blob:|\/|\.{1,2}\/)|\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i;
const NOT_TEXT =
  /^(class(name)?|id|key|ref|href|to|target|rel|type|as|role|variant|size|color|colou?rscheme|tone|intent|theme|align|justify|direction|dir|orientation|placement|position|side|status|state|mode|kind|shape|icon|lang|locale|slot|style|width|height|testid|data-.*|aria-.*|form|htmlfor|method|action|autocomplete|inputmode|pattern|format|currency|tabindex)$/i;
const TEXT_KEY =
  /^(children|label|title|text|heading|subheading|subtitle|caption|description|message|placeholder|content|body|summary|helpertext|hint|tooltip|legend|value|username|displayname|fullname|author)$/i;

/** Which args of a story are text, image and data slots, by name and value. */
export function inferSlots(args: Record<string, unknown>): {
  text: string[];
  images: string[];
  data: string[];
} {
  const text: string[] = [];
  const images: string[] = [];
  const data: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (Array.isArray(value)) {
      if (!NOT_TEXT.test(key)) data.push(key);
      continue;
    }
    if (typeof value !== 'string') continue;
    if (IMAGE_KEY.test(key) && IMAGE_VALUE.test(value)) images.push(key);
    else if (TEXT_KEY.test(key)) text.push(key);
    else if (NOT_TEXT.test(key)) continue;
    // A lone lowercase token reads like an enum value ('primary', 'sm').
    else if (!/^[a-z][a-z0-9_-]{0,15}$/.test(value)) text.push(key);
  }
  return { text, images, data };
}

function isComponent(value: unknown): boolean {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && '$$typeof' in value)
  );
}

function displayName(component: ComponentType<any>): string {
  const named = component as { displayName?: string; name?: string };
  return named.displayName || named.name || 'Component';
}

export function kebab(text: string): string {
  return (
    text
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'case'
  );
}
