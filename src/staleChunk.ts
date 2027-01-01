/**
 * First version of the Deploy Time Machine: one normal build, and a lazy chunk
 * that is missing by the time the still-open tab asks for it. The page is a
 * small slice of Playwright's `Page`; pass the real page in a browser test.
 */
export interface StaleChunkRoute {
  request(): { url(): string };
  fulfill(response: {
    status: number;
    body?: string;
    contentType?: string;
  }): unknown;
}

export interface StaleChunkPage {
  route(
    url: string | RegExp,
    handler: (route: StaleChunkRoute) => unknown,
  ): unknown;
  unroute(
    url: string | RegExp,
    handler?: (route: StaleChunkRoute) => unknown,
  ): unknown;
  on(event: string, handler: (arg: any) => void): unknown;
  off?(event: string, handler: (arg: any) => void): unknown;
  waitForTimeout?(ms: number): Promise<void>;
  mainFrame?(): unknown;
}

export interface StaleChunkOptions {
  /** The Playwright page, or anything with the same few methods. */
  page: StaleChunkPage;
  /** The built chunk URL, or a pattern that matches it. */
  asset: string | RegExp;
  /** HTTP status the missing file answers with. Default 404. */
  status?: number | undefined;
  /** Runs before the fault is armed, for example to fill in a draft. */
  prepare?: (() => unknown) | undefined;
  /** The click or navigation that should load the lazy chunk. */
  trigger: () => unknown;
  /** Waits for the page to finish reacting. Default: one short beat. */
  settle?: (() => unknown) | undefined;
  /**
   * Text the user typed before the fault, and how to read it afterwards.
   * `read` runs after `settle` and returns the field's current value.
   */
  draft?:
    | {
        expected: string;
        read: () => unknown;
      }
    | undefined;
  /**
   * A control the page offers after the failure. `find` reports whether it is
   * on screen; `run` and `recovered` check that using it works.
   */
  retry?:
    | {
        find: () => unknown;
        run?: (() => unknown) | undefined;
        recovered?: (() => unknown) | undefined;
      }
    | undefined;
  /** Longest wait for the fault to be requested. Default 1000. */
  timeoutMs?: number | undefined;
  /** Most full reloads the journey may cause. Default 1. */
  maxReloads?: number | undefined;
}

export interface StaleChunkReport {
  ok: boolean;
  asset: string;
  status: number;
  /** Whether the exact missing asset was requested. A cached or prefetched target is not. */
  exercised: boolean;
  /** Every request for the asset that reached the page's route. */
  requests: string[];
  /** Main-frame navigations after the fault was armed. */
  reloads: number;
  draft?: { expected: string; value: unknown; kept: boolean } | undefined;
  retry?:
    | { found: boolean; recovered?: boolean | undefined }
    | undefined;
  problems: string[];
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Arms a route that makes one built chunk answer `404` (by default), triggers
 * the lazy load, and reports whether the fault was exercised, whether the tab
 * reloaded, whether a draft survived and whether a retry control worked.
 *
 * It also checks the control case's preconditions: a cached target is
 * `exercised: false`, which fails the run rather than counting as resilience.
 */
export async function runStaleChunk(
  options: StaleChunkOptions,
): Promise<StaleChunkReport> {
  const {
    page,
    asset,
    status = 404,
    prepare,
    trigger,
    settle,
    draft,
    retry,
    timeoutMs = 1000,
    maxReloads = 1,
  } = options;
  const label = typeof asset === 'string' ? asset : String(asset);
  const requests: string[] = [];
  let reloads = 0;
  const problems: string[] = [];

  await prepare?.();

  const onNavigate = (frame: unknown) => {
    // Playwright passes the navigated frame. Count only the page's own frame.
    if (!page.mainFrame || frame === page.mainFrame()) reloads++;
  };
  const handler = (route: StaleChunkRoute) => {
    const url = route.request().url();
    requests.push(url);
    return route.fulfill({
      status,
      body: '',
      contentType: 'text/javascript; charset=utf-8',
    });
  };

  page.on('framenavigated', onNavigate);
  await page.route(asset, handler);
  try {
    await trigger();
    const deadline = Date.now() + timeoutMs;
    if (settle) await settle();
    else {
      // Wait for the request to show up, then one more beat for React to paint.
      while (!requests.length && Date.now() < deadline) {
        if (page.waitForTimeout) await page.waitForTimeout(10);
        else break;
      }
      if (page.waitForTimeout) await page.waitForTimeout(20);
      else await sleep(0);
    }
  } finally {
    await page.unroute(asset, handler);
    if (page.off) page.off('framenavigated', onNavigate);
  }

  const exercised = requests.length > 0;
  if (!exercised) {
    problems.push(
      `fault not exercised: the page never requested ${label}. A cached or prefetched chunk proves nothing.`,
    );
  }
  if (reloads > maxReloads) {
    problems.push(
      `the tab reloaded ${reloads} times; at most ${maxReloads} allowed (reload loop?)`,
    );
  }

  let draftReport: StaleChunkReport['draft'];
  if (draft) {
    const value = await draft.read();
    const kept = value === draft.expected;
    draftReport = { expected: draft.expected, value, kept };
    if (!kept) {
      problems.push(
        `the draft was lost: expected ${JSON.stringify(draft.expected)}, got ${JSON.stringify(value)}`,
      );
    }
  }

  let retryReport: StaleChunkReport['retry'];
  if (retry) {
    const found = Boolean(await retry.find());
    if (!found) {
      problems.push('no usable retry control appeared after the missing chunk');
      retryReport = { found: false };
    } else {
      let recovered: boolean | undefined;
      if (retry.run && retry.recovered) {
        await retry.run();
        recovered = Boolean(await retry.recovered());
        if (!recovered) {
          problems.push('the retry control did not recover the page');
        }
      }
      retryReport = { found: true, recovered };
    }
  }

  return {
    ok: problems.length === 0,
    asset: label,
    status,
    exercised,
    requests,
    reloads,
    ...(draftReport ? { draft: draftReport } : {}),
    ...(retryReport ? { retry: retryReport } : {}),
    problems,
  };
}
