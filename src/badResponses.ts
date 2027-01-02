import { createElement, createRef, type ReactElement } from 'react';
import {
  checkUnique,
  describeError,
  ExperimentRoot,
  firstLine,
  idsInTreeOrder,
  startPolling,
  type BlastRadiusRegion,
  type BlastRadiusUnmount,
} from './blastRadius';
import { ChaosContext } from './context';
import { Recorder, type LiveRegion } from './recorder';
import {
  contentBetween,
  isHiddenFromOutside,
  isInvisibleFromOutside,
  lookBetween,
  wordsBetween,
  wordsElsewhere,
  type Content,
  type Marks,
} from './screen';

/**
 * Tells the sweep that the bad response is on its way. Call it where the
 * response is sent, not where it is set up. It hands back what it is given, so
 * it can stand around the response: `() => served(HttpResponse.json(null))`.
 */
export interface Served {
  <T>(response: T): T;
  (): void;
}

/**
 * Makes the app's next requests get the bad response, for example with
 * `server.use()` of MSW. It runs before the page is mounted, and may be async.
 */
export type ServeResponse = (served: Served) => unknown;

/** A bad response, with the regions that it may take off the page. */
export interface BadResponse {
  serve: ServeResponse;
  /**
   * Regions that a fallback rightly replaces when this response comes: that of
   * an error boundary, or of a `<Suspense>` that goes on waiting. Each may be
   * gone, and so may what sits inside it or requires it. None may be blank.
   */
  mayFall?: readonly string[] | undefined;
  /**
   * Resolves once the page shows what it should show with this response, for
   * example `() => screen.findByText('Profile unavailable')`. Without it the
   * page is judged once it has changed and been quiet for `quietMs`, which is
   * too early for one that shows something else first. It may take
   * about `timeoutMs`, plus a short grace, and every region is judged after it
   * as usual.
   */
  ready?: (() => unknown) | undefined;
}

export interface BadResponsesOptions {
  /**
   * Mounts an element somewhere and returns how to unmount it. For example
   * `(element) => render(element)` with React Testing Library.
   */
  mount: (
    element: ReactElement,
  ) => BlastRadiusUnmount | Promise<BlastRadiusUnmount>;
  /**
   * Resolves once the page shows what it shows with its normal responses, for
   * example `() => screen.findByText('Ada')`. Wait for the last thing that
   * loads. It is called once, before any bad response.
   */
  ready: () => unknown;
  /** The bad responses by name. Each is served alone, to a page mounted anew. */
  responses: Readonly<Record<string, ServeResponse | BadResponse>>;
  /**
   * Puts the normal responses back, and clears what the app keeps outside
   * itself. Runs each time the page was unmounted, whatever happened, the first
   * time included.
   */
  reset?: (() => unknown) | undefined;
  /** How long nothing may change before the page counts as finished. Default 150. */
  quietMs?: number | undefined;
  /**
   * The longest wait for a bad response to be asked for, and the longest one
   * for the page to finish after it. Default 1000.
   */
  timeoutMs?: number | undefined;
}

/**
 * What a bad response broke.
 * - `blank`: the region is on the page with nothing to see in it.
 * - `gone`: the region is not on the page, or out of use, and nothing allowed it.
 * - `half-alive`: the region stayed although one it requires is gone.
 * - `empty`: there is nothing left on the whole page.
 * - `escaped`: no boundary caught an error, so the whole page went down.
 */
export interface BadResponsesFinding {
  response: string;
  /** The region, or null for `empty` and `escaped`, which are about the page. */
  region: string | null;
  kind: 'blank' | 'gone' | 'half-alive' | 'empty' | 'escaped';
  message: string;
}

export interface BadResponsesRow {
  /** The name of the bad response. */
  response: string;
  /**
   * - `held`: the response was served, and nothing broke.
   * - `broken`: the response was served, and there are findings.
   * - `escaped`: an error got past every boundary in the app.
   * - `unreached`: the response was not served to this page, or the page never
   *   used it, because something had kept the normal one. Or the page did not
   *   start afresh: a part began as an earlier bad response had left it. The
   *   row proves nothing and never passes.
   */
  outcome: 'held' | 'broken' | 'escaped' | 'unreached';
  /**
   * What each region was once the page had finished: `up` with content, `blank`
   * or `gone`. Only of regions that had content with the normal responses, and
   * empty when the row is `unreached`.
   */
  regions: Record<string, 'up' | 'blank' | 'gone'>;
  /** Whether anything on the page changed once the response had been served. */
  changed: boolean;
  /**
   * Regions that are up, but still looked, when the time was over, as they did
   * before the response, and not as they do with the normal ones. That is right for a
   * response that never arrives. Otherwise look whether they say that they are
   * loading for ever, or whether something still tries again.
   */
  unchanged: string[];
  /**
   * Regions that had to load on the normal page, but looked here from the very
   * first as they do with their normal responses, and still did at the end.
   * That is right for a part whose code is loaded once. One that shows data may
   * have it from a cache outside the app, and then this row says nothing of it.
   */
  kept: string[];
  findings: BadResponsesFinding[];
  /**
   * What people read under this response where it is not what they read with
   * the normal ones, in tree order, the rest of the page last. Not in a row
   * that is `escaped` or `unreached`. `formatWords` prints it. It is not
   * enumerable: a report that you compare or print stays as it is without it,
   * and a copy does not have it.
   */
  words?:
    | {
        /** The region, without the regions inside it, or null for what is in none. */
        region: string | null;
        /**
         * What it says, with a line for each block. Empty when it is blank, and
         * null when nobody sees it.
         */
        text: string | null;
        /** What it says with the normal responses, or null when nobody sees it. */
        normally: string | null;
      }[]
    | undefined;
}

export interface BadResponsesReport {
  /** True only when there were no problems and the page held with every response. */
  ok: boolean;
  /** Steady regions on screen with the normal responses, in tree order. */
  regions: BlastRadiusRegion[];
  /** Problems with the test itself, such as a region that was blank from the start. */
  problems: string[];
  /** One row per bad response, in the order of `responses`. */
  rows: BadResponsesRow[];
  /** Those of every row, in order. */
  findings: BadResponsesFinding[];
  summary: {
    responses: number;
    held: number;
    broken: number;
    escaped: number;
    unreached: number;
  };
}

/** How each region looks, by id, and the rest of the page, under ''. */
type Looks = ReadonlyMap<string, string>;

/** What each region says that is seen, by id, and the rest of the page, under ''. */
type Words = ReadonlyMap<string, string>;

/** How the page of one bad response began and ended. */
interface Visit {
  response: string;
  atFirst: Looks;
  atLast: Looks;
}

/** What the sweep keeps of the page with its normal responses. */
interface Normal {
  /** Those that had content, one of each id. Only these are judged. */
  regions: LiveRegion[];
  looks: Looks;
  words: Words;
  /** How its first commit looked. */
  atFirst: Looks;
  /** Whether nothing was on the page, as when all of it is in a portal. */
  blank: boolean;
}

/**
 * Serves `app` one bad response at a time, such as a `null` where it expects a
 * profile, and finds the regions that went blank or vanished.
 *
 * It mounts the app once with its normal responses. Then, for each bad one, it
 * mounts the app anew, waits until the response was served and the page has
 * finished with it, and expects every region that had content to have some
 * still. A message such as "Profile unavailable" is content.
 *
 * `app` is an element, or a function that makes a new one for each mount. Use
 * the function when the app has a cache, such as a query client, so that none
 * carries what it kept into the next mount.
 *
 * The exact rules are at
 * https://reactchaos.dev/docs/bad-responses#how-a-page-is-judged.
 */
export async function runBadResponses(
  app: ReactElement | (() => ReactElement),
  options: BadResponsesOptions,
): Promise<BadResponsesReport> {
  const quietMs = options.quietMs ?? 150;
  const timeoutMs = options.timeoutMs ?? 1000;
  const problemSet = new Set<string>();
  const problems = {
    push: (problem: string) => void problemSet.add(problem),
  };
  const mount = async <T>(page: Page, run: () => Promise<T>): Promise<T> => {
    const mounted = options.mount(
      page.around(typeof app === 'function' ? app() : app),
    );
    // No `await` where none is needed: data may arrive in that gap.
    const unmount = 'then' in mounted ? await mounted : mounted;
    try {
      return await outsideAct(run);
    } finally {
      if (typeof unmount === 'function') unmount();
      else unmount.unmount();
    }
  };
  const finish = async (page: Page, when: string, done: () => boolean) => {
    const moving = await page.finish(quietMs, timeoutMs, done);
    if (moving === undefined) return;
    const what = moving ? `"${moving}"` : 'The page, outside its regions,';
    problems.push(
      `${what} was still changing after ${timeoutMs} ms ${when}. Hold still in the test what changes by itself, or raise timeoutMs if it was loading.`,
    );
  };

  const reset = async (after: string) => {
    try {
      await options.reset?.();
    } catch (error) {
      problems.push(
        `reset failed after ${after}, so the responses after it may not be the normal ones: ${firstLine(error)}`,
      );
    }
  };

  const first = new Page();
  let normal: Normal | undefined;
  let regions: BlastRadiusRegion[] = [];
  await mount(first, async () => {
    let failure: { error: unknown } | undefined;
    try {
      await options.ready();
    } catch (error) {
      failure = { error };
    }
    if (!failure) {
      await finish(first, 'with the normal responses', () =>
        first.regions().every((region) => first.contentOf(region) === 'full'),
      );
    }
    const [crash] = first.recorder.escapes;
    if (crash) {
      problems.push(
        `The app crashed with its normal responses: ${describeError(crash.error)}`,
      );
    } else if (failure) {
      problems.push(
        `ready failed, so no bad response was tried: ${firstLine(failure.error)}`,
      );
    } else {
      regions = describeRegions(first, problems);
      normal = describeNormal(first, regions, problems);
    }
  }).finally(() => reset('the normal page'));

  const responses = Object.entries(options.responses).map(
    ([name, response]) => ({
      name,
      serve: typeof response === 'function' ? response : response.serve,
      mayFall:
        typeof response === 'function' ? [] : [...(response.mayFall ?? [])],
      ready: typeof response === 'function' ? undefined : response.ready,
    }),
  );
  if (responses.length === 0) {
    problems.push('responses is empty, so there was nothing to serve.');
  }

  const rows: BadResponsesRow[] = [];
  const visits: Visit[] = [];
  /** The response whose page is mounted, so that a stray one is noticed. */
  let turn: { name: string; page: Page } | undefined;
  for (const { name, serve, mayFall, ready } of normal ? responses : []) {
    const known = normal!;
    for (const id of mayFall) {
      if (!regions.some((region) => region.id === id)) {
        problems.push(
          `mayFall of "${name}" has "${id}", which is not a region of the page with its normal responses.`,
        );
      }
    }
    const page = new Page();
    let settingUp = false;
    let tooEarly = false;
    const served = ((response?: unknown) => {
      if (turn?.name === name) turn.page.serve();
      else if (turn) {
        problems.push(
          `"${name}" was served while it was the turn of "${turn.name}", so that row may show what the wrong response did. Put the normal responses back in reset. If it does so already, a request of the page before was still on its way.`,
        );
      } else if (settingUp) tooEarly = true;
      return response;
    }) as Served;

    const unreached = (problem: string): BadResponsesRow => {
      problems.push(problem);
      return {
        response: name,
        outcome: 'unreached',
        regions: {},
        changed: false,
        unchanged: [],
        kept: [],
        findings: [],
      };
    };
    const visit = async (): Promise<BadResponsesRow> => {
      await page.waitForServed(timeoutMs);
      const [crash] = page.recorder.escapes;
      if (!page.servedLooks) {
        return unreached(
          crash
            ? `The app crashed before "${name}" was served: ${describeError(crash.error)}`
            : tooEarly
              ? `"${name}" called served while it was set up, before the page asked for anything. Call served where the response is sent, inside the handler.`
              : `"${name}" was never served: the page did not ask for it within ${timeoutMs} ms. Either served is not called where the response is sent, or the request is another one, or a cache made outside the app kept the normal response. For a cache, pass the app as a function that makes a new one, or clear it in reset.`,
        );
      }
      const failure = ready && (await failureOf(ready, timeoutMs));
      await finish(
        page,
        `with "${name}"`,
        () =>
          page.recorder.escapes.length > 0 ||
          (page.hasChanged(known) && !page.staleOf(known).length),
      );
      // An error that went past every boundary says it better.
      if (failure && !page.recorder.escapes.length) {
        problems.push(`The ready of "${name}" failed: ${failure.reason}`);
      }
      const changed = page.hasChanged(known);
      const kept = page.keptOf(known);
      if (
        !changed &&
        kept.length &&
        sameLooks(page.looks(), known.looks) &&
        // Its own ready said that this is what the page should show.
        (!ready || failure)
      ) {
        return unreached(
          `"${name}" was served, but the page looked from the start as it does with its normal responses, and nothing changed. ${kept.filter(Boolean).length ? `"${kept.filter(Boolean).join('", "')}"` : 'It'} had to load the first time. Either a cache made outside the app kept the data: pass the app as a function that makes a new one, or clear it in reset. Or a part only had to load its code, as with React.lazy: load that before the sweep. If the page is right to look like this, say so in the ready of this response.`,
        );
      }
      // A crash is worth telling even then.
      const left = page.recorder.escapes.length
        ? undefined
        : page.leftBy(visits, known);
      if (left) {
        const parts = left.parts.filter(Boolean);
        return unreached(
          `"${name}" was served to a page that did not start afresh: ${parts.length ? `"${parts.join('", "')}"` : 'it'} looked from the start as "${left.response}" had left it, so a cache or a store outside the app kept that. Pass the app as a function that makes a new one, or clear it in reset. If a part only had to load its code, as with React.lazy, load that before the sweep.`,
        );
      }
      checkUnique(page.regions(), problems);
      const judged = judge(name, mayFall, known, page);
      const row: BadResponsesRow = {
        response: name,
        ...judged,
        changed,
        unchanged: page
          .staleOf(known)
          .filter((id) => judged.regions[id] === 'up'),
        kept: kept.filter((id) => judged.regions[id] === 'up'),
      };
      if (row.outcome !== 'escaped') {
        const value = compareWords(known.words, page.words());
        Object.defineProperty(row, 'words', { value });
      }
      return row;
    };

    let row: BadResponsesRow;
    try {
      let failure: { error: unknown } | undefined;
      settingUp = true;
      try {
        await serve(served);
      } catch (error) {
        failure = { error };
      }
      settingUp = false;
      if (failure) {
        row = unreached(
          `"${name}" could not be set up, so it was not tried: ${firstLine(failure.error)}`,
        );
      } else {
        turn = { name, page };
        row = await mount(page, async () => {
          const row = await visit();
          visits.push({
            response: name,
            atFirst: page.atFirst ?? new Map(),
            atLast: page.looks(),
          });
          return row;
        });
      }
    } finally {
      turn = undefined;
      await reset(`"${name}"`);
    }
    rows.push(row);
  }

  const count = (outcome: BadResponsesRow['outcome']) =>
    rows.filter((row) => row.outcome === outcome).length;
  const summary = {
    responses: rows.length,
    held: count('held'),
    broken: count('broken'),
    escaped: count('escaped'),
    unreached: count('unreached'),
  };
  return {
    ok:
      problemSet.size === 0 && rows.length > 0 && summary.held === rows.length,
    regions,
    problems: [...problemSet],
    rows,
    findings: rows.flatMap((row) => row.findings),
    summary,
  };
}

/** One mount of the app, and what can be read off it. */
class Page {
  readonly recorder = new Recorder(true);
  /** How the page looked when the bad response was first served. */
  servedLooks: Looks | undefined;
  private timesServed = 0;
  /** The response was served while React rendered, before there was a page. */
  private servedAtOnce = false;
  /** How the first commit looked. */
  atFirst: Looks | undefined;
  /** What stood in the document before the app was mounted. */
  private before: ReadonlySet<Node> = new Set();
  private readonly start = createRef<HTMLTemplateElement>();
  private readonly end: { current: HTMLTemplateElement | null } = {
    current: null,
  };

  around(app: ReactElement): ReactElement {
    const { recorder } = this;
    this.before = everythingIn(document.body);
    return createElement(
      ChaosContext.Provider,
      { value: { sweep: recorder } },
      createElement('template', { ref: this.start }),
      createElement(ExperimentRoot, { recorder }, app),
      createElement('template', {
        // React sets this one last, with the whole commit on the page and its
        // regions registered.
        ref: (end: HTMLTemplateElement | null) => {
          this.end.current = end;
          if (end) this.atFirst ??= this.looks();
        },
      }),
    );
  }

  serve(): void {
    this.timesServed++;
    this.servedAtOnce ||= !this.servedLooks && !this.marks;
    this.servedLooks ??= this.looks();
  }

  regions(): LiveRegion[] {
    return [...this.recorder.regions.values()];
  }

  private get marks(): Marks | undefined {
    const start = this.start.current;
    const end = this.end.current;
    return start && end ? { start, end } : undefined;
  }

  /** Leads from the start of each region to its end. */
  private get inner(): ReadonlyMap<Node, Node> {
    return new Map(
      this.regions().flatMap(({ marks }) =>
        marks ? [[marks.start, marks.end] as const] : [],
      ),
    );
  }

  contentOf({ marks }: LiveRegion): Content {
    return marks ? contentBetween(marks, this.marks) : 'blank';
  }

  isHidden({ marks }: LiveRegion): boolean {
    const page = this.marks;
    return (
      !!marks &&
      !!page &&
      (isHiddenFromOutside(marks, page) || isInvisibleFromOutside(marks, page))
    );
  }

  /** Whether nothing is left on the page, a region in a portal included. */
  isBlank(): boolean {
    return (
      (!this.marks || contentBetween(this.marks) === 'blank') &&
      this.regions().every(
        (region) => this.isHidden(region) || this.contentOf(region) === 'blank',
      )
    );
  }

  /**
   * How the parts look, to tell when the page has changed. `visibility` is not
   * in it: what turns invisible often only makes room for what comes next, so
   * that alone does not finish a page.
   */
  looks(): Looks {
    const page = this.marks;
    const regions = this.regions();
    const inner = this.inner;
    const looks = new Map<string, string>();
    looks.set('', page ? lookBetween(page, inner) : '');
    for (const region of regions) {
      const { id, marks, available } = region;
      const look = [
        looks.get(id) ?? '',
        available ? 'on' : 'off',
        marks ? lookBetween(marks, inner) : '',
        marks && page && isHiddenFromOutside(marks, page) ? 'hidden' : '',
      ];
      looks.set(id, look.join('|'));
    }
    return looks;
  }

  /** What people read now. A region that nobody sees has no entry. */
  words(): Words {
    const page = this.marks;
    const words = new Map<string, string>();
    if (!page) return words;
    const { inner } = this;
    const seen = this.regions().filter((region) => !this.isHidden(region));
    for (const id of idsInTreeOrder(seen, 'region', this.recorder)) {
      const regions = seen.filter((region) => region.id === id);
      const said = joinLines(
        ...regions.map(({ marks }) =>
          marks ? wordsBetween(marks, page, inner) : '',
        ),
      );
      const contents = regions.map((region) => this.contentOf(region));
      const wordless = contents.includes('full')
        ? '[no words]'
        : contents.includes('loading')
          ? '[loading]'
          : '';
      words.set(id, said || wordless);
    }
    const elsewhere = wordsElsewhere(page, inner, this.before);
    return words.set('', joinLines(wordsBetween(page, page, inner), elsewhere));
  }

  /**
   * Whether anything looks different than when the response was served. A page
   * that asks while it renders is served before it has a look. What it shows
   * first is then what it shows while it waits, unless the normal page shows
   * that it never waits.
   */
  hasChanged(normal: Normal): boolean {
    if (this.servedAtOnce) {
      this.servedAtOnce = false;
      const now = this.looks();
      const waits = !sameLooks(normal.atFirst, normal.looks);
      if (waits && this.atFirst && sameLooks(this.atFirst, now)) {
        this.servedLooks = now;
      }
    }
    return !!this.servedLooks && !!differs(this.servedLooks, this.looks());
  }

  /**
   * The parts, '' for the rest of the page among them, that look as they did
   * when the response was served, and otherwise with the normal responses: so
   * they may be waiting for it. For a region that is absent, what it would
   * stand in has to have changed.
   */
  staleOf({ regions, looks }: Normal): string[] {
    const then = this.servedLooks;
    if (!then) return [];
    const now = this.looks();
    return ['', ...regions.map(({ id }) => id)].filter((id) => {
      if (now.get(id) === looks.get(id)) return false;
      const place = placeOf(id, regions, then, now);
      return steady(then.get(place)) === steady(now.get(place));
    });
  }

  /**
   * The parts, '' among them, that were not there at first on the normal page,
   * and have been here from the first commit to now.
   */
  keptOf({ regions, looks, atFirst }: Normal): string[] {
    const now = this.looks();
    return ['', ...regions.map(({ id }) => id)].filter((id) => {
      const look = looks.get(id);
      return (
        atFirst.get(id) !== look &&
        this.atFirst?.get(id) === look &&
        now.get(id) === look
      );
    });
  }

  /**
   * The earlier response that left something behind, with the parts that show
   * it: each looked from the first commit as that response had made it look.
   * A page that starts afresh looks at first as it did at first before. So
   * what counts is a look that the earlier page came to, and did not start
   * with. A part that never changed on the normal page is left out: it had
   * nothing to keep. For a region that is absent both times, it is the look of
   * what it would stand in.
   */
  leftBy(
    earlier: readonly Visit[],
    { regions, looks, atFirst }: Normal,
  ): { response: string; parts: string[] } | undefined {
    const first = this.atFirst;
    if (!first) return undefined;
    for (const visit of earlier) {
      const parts = regions.flatMap(({ id }) => {
        // It had nothing to load on the normal page, or its code had not come.
        if (atFirst.get(id) === looks.get(id)) return [];
        const place = placeOf(id, regions, first, visit.atLast);
        const look = first.get(place);
        const normal = looks.get(place);
        const loading = atFirst.get(place);
        if (look === loading || look === normal) return [];
        const began = visit.atFirst.get(place);
        const left = visit.atLast.get(place);
        if (steady(look) !== steady(left)) return [];
        if (steady(began) !== steady(left)) return [place];
        // The normal data was kept too, so "3 things" only became "0 things".
        // A clock beside it goes on: one number that stood still is enough.
        const was = numbersIn(normal);
        const then = numbersIn(began);
        const now = numbersIn(look);
        return steady(began) === steady(normal) &&
          steady(loading) !== steady(normal) &&
          numbersIn(left).some(
            (n, i) => n === now[i] && n !== then[i] && then[i] === was[i],
          )
          ? [place]
          : [];
      });
      if (parts.length) {
        return { response: visit.response, parts: [...new Set(parts)] };
      }
    }
    return undefined;
  }

  async waitForServed(timeoutMs: number): Promise<void> {
    const poll = startPolling();
    let now = 0;
    while (!this.timesServed && now < timeoutMs) now = await poll();
  }

  /**
   * Resolves once nothing has changed for `quietMs` and a few polls in a row,
   * and `done` agrees. When `timeoutMs` is over it no longer asks `done`; if
   * something changes even then, it resolves with the id of that part, or ''.
   * Counting polls matters: after a slow render the first timer fires late,
   * and elapsed time alone would call that quiet.
   */
  async finish(
    quietMs: number,
    timeoutMs: number,
    done: () => boolean,
  ): Promise<string | undefined> {
    const poll = startPolling();
    let looks = this.looks();
    let { timesServed } = this;
    let quietSince = 0;
    let quietPolls = 0;
    for (;;) {
      const now = await poll();
      const late = now >= timeoutMs;
      const before = looks;
      looks = this.looks();
      const moving = differs(before, looks);
      if (moving && late) return moving.id;
      // Another request for the response is a change, but polling has no end.
      if (moving || (this.timesServed !== timesServed && !late)) {
        timesServed = this.timesServed;
        quietSince = now;
        quietPolls = 0;
      } else if (
        ++quietPolls >= 3 &&
        now - quietSince >= quietMs &&
        (late || done())
      ) {
        return undefined;
      }
    }
  }
}

/** Why a `ready` failed, or undefined. One that takes too long has failed. */
async function failureOf(
  ready: () => unknown,
  timeoutMs: number,
): Promise<{ reason: string } | undefined> {
  // A wait of its own, such as `findByText`, often ends at the same time. It
  // knows what it waited for, so it gets a moment to say that.
  const limit = timeoutMs + 500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ready(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`it took longer than ${timeoutMs} ms`)),
          limit,
        );
      }),
    ]);
    return undefined;
  } catch (error) {
    return { reason: firstLine(error) };
  } finally {
    clearTimeout(timer);
  }
}

const joinLines = (...texts: string[]) => texts.filter(Boolean).join('\n');

/** The parts that do not say the same, those of the normal page first. */
function compareWords(
  normal: Words,
  now: Words,
): NonNullable<BadResponsesRow['words']> {
  const ids = new Set([...normal.keys(), ...now.keys()]);
  ids.delete('');
  return [...ids, ''].flatMap((id) => {
    const text = now.get(id) ?? null;
    const normally = normal.get(id) ?? null;
    return text === normally ? [] : [{ region: id || null, text, normally }];
  });
}

function everythingIn(root: Node): ReadonlySet<Node> {
  const walker = document.createTreeWalker(root);
  const nodes = new Set<Node>();
  while (walker.nextNode()) nodes.add(walker.currentNode);
  return nodes;
}

/** A look without its numbers, so that a clock or a counter is no change. */
const steady = (look: string | undefined) => look?.replace(/\d+/g, '0');

const numbersIn = (look: string | undefined) => look?.match(/\d+/g) ?? [];

/** The first part that looks different, numbers apart, regions before the rest. */
function differs(a: Looks, b: Looks): { id: string } | undefined {
  const ids = new Set([...a.keys(), ...b.keys()]);
  ids.delete('');
  const id = [...ids, ''].find((id) => steady(a.get(id)) !== steady(b.get(id)));
  return id === undefined ? undefined : { id };
}

/**
 * Where to look for region `id`: at itself, or if it is absent both times, at
 * the closest region around it that is not. '' is the page.
 */
function placeOf(
  id: string,
  regions: readonly LiveRegion[],
  a: Looks,
  b: Looks,
): string {
  if (!id || a.has(id) || b.has(id)) return id;
  const scope = regions.find((region) => region.id === id)?.scope ?? [];
  const around = scope.filter(({ kind }) => kind === 'region');
  return placeOf(around[around.length - 1]?.id ?? '', regions, a, b);
}

const sameLooks = (a: Looks, b: Looks) =>
  a.size === b.size && [...a].every(([id, look]) => b.get(id) === look);

/**
 * Runs `wait` as React Testing Library runs its own waits: data that arrives
 * meanwhile updates the page as in a browser, and React does not warn that it
 * was outside of `act`.
 */
async function outsideAct<T>(wait: () => Promise<T>): Promise<T> {
  const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: unknown };
  const before = scope.IS_REACT_ACT_ENVIRONMENT;
  if (before !== true) return wait();
  scope.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    return await wait();
  } finally {
    scope.IS_REACT_ACT_ENVIRONMENT = before;
  }
}

/** The regions of the normal page, and what is wrong with their names. */
function describeRegions(
  page: Page,
  problems: { push(problem: string): void },
): BlastRadiusRegion[] {
  const found = page.regions();
  checkUnique(found, problems);
  const ids = idsInTreeOrder(found, 'region', page.recorder);
  if (ids.length === 0) {
    problems.push(
      'No <SteadyState> regions rendered, so nothing was measured.',
    );
  }
  return ids.map((id) => {
    const requires = [
      ...new Set(
        found
          .filter((region) => region.id === id)
          .flatMap((region) => region.requires),
      ),
    ];
    for (const required of requires) {
      if (!ids.includes(required)) {
        problems.push(
          `"${id}" requires "${required}", which is not a region that rendered.`,
        );
      }
    }
    return { id, requires };
  });
}

/** What the bad responses are held against. A region that has nothing to lose is a problem. */
function describeNormal(
  page: Page,
  regions: BlastRadiusRegion[],
  problems: { push(problem: string): void },
): Normal {
  const tested = page.regions().filter((region) => {
    const problem = untested(region, page);
    if (problem) problems.push(problem);
    return !problem;
  });
  return {
    regions: regions.flatMap(({ id }) => {
      const region = tested.find((region) => region.id === id);
      return region ? [region] : [];
    }),
    looks: page.looks(),
    words: page.words(),
    atFirst: page.atFirst ?? new Map(),
    blank: page.isBlank(),
  };
}

/** Why a region of the normal page cannot be judged, if so. */
function untested(region: LiveRegion, page: Page): string | undefined {
  const so = `"${region.id}" ${region.available ? '' : 'was not available '}`;
  if (!region.available) {
    return `${so}with the normal responses, so no bad one can show what happens to it.`;
  }
  if (page.isHidden(region)) {
    return `${so}was hidden with the normal responses, so no bad one can show what happens to it.`;
  }
  const content = page.contentOf(region);
  if (content === 'full') return undefined;
  if (content === 'loading') {
    return `${so}was still loading with the normal responses, so no bad one can show what happens to it. Wait for its data in ready.`;
  }
  return `${so}was blank with the normal responses, so no bad one can show what happens to it. If its data had not arrived, or it was not visible yet, wait for that in ready. If it is in a portal or drawn by CSS, it cannot be seen here. If it is a chart that draws nothing in jsdom, give it a size. If it is rightly empty, or an icon that the test runner replaced, mark something larger around it.`;
}

/** Judges one page, which has finished, against what the normal one had. */
function judge(
  response: string,
  mayFall: string[],
  normal: Normal,
  page: Page,
): Pick<BadResponsesRow, 'outcome' | 'regions' | 'findings'> {
  const states = new Map<string, 'up' | 'blank' | 'gone'>();
  /** What to say of a region that is gone. */
  const how = new Map<string, string>();
  for (const { id } of normal.regions) {
    const live = page.regions().filter((region) => region.id === id);
    const usable = live.filter((region) => region.available);
    const seen = usable.filter((region) => !page.isHidden(region));
    states.set(
      id,
      !seen.length
        ? 'gone'
        : seen.some((region) => page.contentOf(region) === 'blank')
          ? 'blank'
          : 'up',
    );
    if (!seen.length) {
      how.set(
        id,
        usable.length
          ? 'is hidden by something around it'
          : live.length
            ? 'is out of use (available={false})'
            : 'is gone from the page',
      );
    }
  }
  const result = (findings: BadResponsesFinding[], escaped = false) => ({
    outcome: escaped
      ? ('escaped' as const)
      : findings.length
        ? ('broken' as const)
        : ('held' as const),
    regions: Object.fromEntries(states),
    findings,
  });

  const [crash] = page.recorder.escapes;
  if (crash) {
    const message = `No error boundary caught this, so the whole page went down: ${describeError(crash.error)}`;
    return result([{ response, region: null, kind: 'escaped', message }], true);
  }

  /** What a region stood in or required with the normal responses. */
  const holdersOf = new Map(
    normal.regions.map(({ id, scope, requires }) => [
      id,
      [
        ...scope.filter(({ kind }) => kind === 'region').map(({ id }) => id),
        ...requires,
      ].filter((other) => other !== id),
    ]),
  );
  const down = (id: string) => states.get(id) === 'gone';
  const allowed = new Set(mayFall.filter(down));
  // Each loss is reported once, at its source: what stood in a region that is
  // broken itself, or required one, could not have stayed.
  const lost = new Set(
    [...states.keys()].filter((id) => states.get(id) !== 'up'),
  );
  for (let size = -1; size !== allowed.size;) {
    size = allowed.size;
    for (const id of states.keys()) {
      if (down(id) && holdersOf.get(id)!.some((other) => allowed.has(other))) {
        allowed.add(id);
      }
    }
  }
  const leadsTo = (from: string, to: string, seen = new Set<string>()) => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return explainers(from).some((id): boolean => leadsTo(id, to, seen));
  };
  const explainers = (id: string) =>
    down(id)
      ? holdersOf
          .get(id)!
          .filter((other) => lost.has(other) && !allowed.has(other))
      : [];

  const findings: BadResponsesFinding[] = [];
  const find = (
    region: string | null,
    kind: BadResponsesFinding['kind'],
    message: string,
  ) => findings.push({ response, region, kind, message });
  for (const { id, requires } of normal.regions) {
    const state = states.get(id);
    if (state === 'blank') {
      find(
        id,
        'blank',
        `"${id}" is on the page with nothing to see in it. Say there what is wrong. If it is a skeleton that waits, give it aria-busy="true".`,
      );
    } else if (state === 'gone') {
      if (allowed.has(id)) continue;
      if (explainers(id).some((other) => !leadsTo(other, id))) continue;
      find(
        id,
        'gone',
        `"${id}" ${how.get(id)}. If a fallback rightly stands in its place, of an error boundary or of a <Suspense> that waits, list it in mayFall. If nothing does, as with {data && <SteadyState>}, say there what is wrong, inside the <SteadyState>.`,
      );
    } else {
      const missing = requires.filter(down);
      if (missing.length) {
        find(
          id,
          'half-alive',
          `"${id}" is still up while "${missing.join('", "')}", which it requires, is gone.`,
        );
      }
    }
  }
  if (page.isBlank() && !normal.blank) {
    find(null, 'empty', 'There is nothing left on the whole page.');
  }
  return result(findings);
}
