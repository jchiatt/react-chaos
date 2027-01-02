/** What `runOldTab` uses of Playwright, by shape: the user's own copy brings the types. */
interface Request {
  url(): string;
  resourceType(): string;
  isNavigationRequest(): boolean;
  frame(): unknown;
  headers(): Record<string, string>;
}
interface Response {
  request(): Request;
  status(): number;
  headers(): Record<string, string>;
  text(): Promise<string>;
}
interface Route {
  request(): Request;
  fallback(): Promise<void>;
  fulfill(response: {
    status: number;
    headers: Record<string, string>;
    body: string;
  }): Promise<void>;
}

/** The parts of a Playwright `Locator` it uses. */
export interface OldTabLocator {
  isVisible(): Promise<boolean>;
  evaluate(
    read: (element: any) => any,
    arg?: undefined,
    options?: { timeout?: number },
  ): Promise<any>;
}

/** The parts of a Playwright `Page` it uses. */
export interface OldTabPage {
  url(): string;
  mainFrame(): unknown;
  close(): Promise<void>;
  evaluate(read: () => any): Promise<any>;
  on(event: 'response', listener: (response: Response) => void): unknown;
  on(
    event: 'request' | 'requestfinished' | 'requestfailed',
    listener: (request: Request) => void,
  ): unknown;
  route(
    url: (url: URL) => boolean,
    handler: (route: Route) => Promise<void>,
  ): Promise<unknown>;
}

/**
 * One kind of deploy: the missing files answer `404`, or 200 with the app's
 * `page`; or a reload still gets the `old page`, which asks for them again.
 */
export type OldTabDeploy = '404' | 'page' | 'old page';

export interface OldTabOptions<Page extends OldTabPage = OldTabPage> {
  /** Opens the page and types what a person would. The deploy comes right after it. */
  open: (page: Page) => Promise<unknown>;
  /** What the person does in the old tab, such as a click that loads a panel. */
  action: (page: Page) => Promise<unknown>;
  /** What the person wanted, such as the open panel. It may not be there before the action. */
  ready: (page: Page) => OldTabLocator;
  /** The fields whose content has to survive. `() => []` says that nothing typed matters. */
  keep: (page: Page) => OldTabLocator | readonly OldTabLocator[];
  /** What a person can press if `ready` does not come, such as the app's own "Reload" button. */
  recover?: ((page: Page) => Promise<unknown>) | undefined;
  /** What your host answers for a file that is gone. Default: both, one after the other. */
  missing?: readonly ('404' | 'page')[] | undefined;
  /**
   * Keeps the text that comes onto the screen in the report, such as an error.
   * Reports end up in logs, and the text can be private. Default false.
   */
  screen?: boolean | undefined;
  /**
   * How long to wait for `ready`, in ms. Default 5000. The whole run stops waiting
   * after five times this. Give the test at least 5 seconds more, for the report.
   */
  timeout?: number | undefined;
}

export interface OldTabFinding {
  /**
   * `stuck`: `ready` never came. `loop`: the page reloaded again and again.
   * `lost`: a field lost what was typed. `blank`: nothing was left to see.
   */
  kind: 'stuck' | 'loop' | 'lost' | 'blank';
  message: string;
}

export interface OldTabRow {
  deploy: OldTabDeploy;
  /**
   * `held`: the person got what they wanted, and nothing was lost. For `old
   * page` it only means that the page stopped reloading and is not blank.
   * `unreached` proves nothing; `why` says what was missing for a proof.
   */
  outcome: 'held' | 'broken' | 'unreached';
  why?: string;
  findings: OldTabFinding[];
  /** The missing files that the old tab asked for. */
  missing: string[];
  /** How often the page loaded again. */
  reloads: number;
  /** `recover` was needed. */
  recovered: boolean;
  /** The person had to do the action a second time. */
  again: boolean;
  /** Whether new text came onto the screen after the action. */
  news: boolean;
  /** That text, with the option `screen`. */
  screen?: string;
}

export interface OldTabReport {
  /** No problems, and every row held. */
  ok: boolean;
  /** The files the action loads, which are gone after the deploy. */
  files: string[];
  /** Files it loads from another origin. They were not made to go missing. */
  elsewhere: string[];
  /** How many fields had to keep their content. */
  kept: number;
  rows: OldTabRow[];
  /** What kept the test from being one. Then there are no rows. */
  problems: string[];
  /** As in a row, for the journey without a deploy. */
  news: boolean;
  screen?: string;
}

/** How long something has to last to count, in ms. */
const CALM = 400;
/** So many loads after one action of the person are a loop. */
const LOOP = 4;

/** What a page has to have before its `load` event, by Playwright's names. */
const PARTS = ['document', 'stylesheet', 'script', 'image', 'font', 'media'];

/** Not `Date.now()`, which stands still in a test that holds the date. */
const clock = () => performance.now();
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const firstLine = (error: unknown) =>
  String((error as Error)?.message ?? error)
    .split('\n')[0]!
    .replace(/\bhttps?:\/\/\S+/g, 'an address');
/** Whether a page of HTML has the name of this file in it. */
const names = (html: string, file: string) => {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const sign = /[\w.-]/;
  for (let at = -1; (at = html.indexOf(name, at + 1)) >= 0;)
    if (
      !sign.test(html[at - 1] ?? '') &&
      !sign.test(html[at + name.length] ?? '')
    )
      return true;
  return false;
};
const isCode = (request: Request) =>
  ['script', 'stylesheet'].includes(request.resourceType()) ||
  /\.(m?js|css)$/.test(new URL(request.url()).pathname);

/** `what`, or `other` if it takes longer: a page can be stuck in a script. */
function within<T, O>(ms: number, what: Promise<T>, other: O) {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<O>((done) => {
    // The time that is left can be below zero, and Node warns of that.
    timer = setTimeout(done, Math.max(0, ms), other);
  });
  return Promise.race([what, late]).finally(() => clearTimeout(timer));
}

/** What is in a field. `undefined`: it did not come, or not say, within `ms`. */
const read = (field: OldTabLocator, ms: number): Promise<string | undefined> =>
  within(
    ms + 500,
    field.evaluate(
      (element) =>
        /^(checkbox|radio)$/.test(element.type)
          ? String(element.checked)
          : element.selectedOptions
            ? [...element.selectedOptions].map((o) => o.value).join(', ')
            : /^(INPUT|TEXTAREA)$/.test(element.tagName)
              ? element.value
              : element.textContent,
      undefined,
      { timeout: ms },
    ),
    undefined,
  ).catch(() => undefined);

/** A field as the test names it, such as `getByLabel('Name')`: its own label may say something private. */
const nameOf = (field: OldTabLocator, i: number) => {
  const name = String(field);
  return name.startsWith('[object') ? `field ${i + 1} of \`keep\`` : name;
};

/**
 * Plays one journey in a tab that was open during a deploy. From the moment
 * `open` is done, every script and stylesheet of the page's own origin that
 * the tab has not loaded yet is gone, until the page really loads again: then
 * the tab is on the new build, and everything is there.
 *
 * It plays the journey once without a deploy, to learn what the action loads,
 * and once per kind of deploy, each in a page of its own. Pass Playwright's
 * `browser`.
 */
export async function runOldTab<Page extends OldTabPage>(
  browser: { newPage(): Promise<Page> },
  options: OldTabOptions<Page>,
): Promise<OldTabReport> {
  const answers = options.missing ?? ['404', 'page'];
  if (!answers.length || answers.some((a) => a !== '404' && a !== 'page'))
    throw new Error(
      `react-chaos/old-tab: \`missing\` takes '404', 'page' or both`,
    );
  const end = clock() + 5 * (options.timeout ?? 5000);
  const usual = await play(browser, options, end);
  const { files, elsewhere, kept, problems } = usual;
  const report: OldTabReport = {
    ok: false,
    files,
    elsewhere,
    kept,
    rows: [],
    problems,
    ...newText(usual),
  };
  if (usual.problems.length) return report;

  const needed = new Set(usual.files);
  const row = async (deploy: OldTabDeploy, answer: '404' | 'page') =>
    judge(
      deploy,
      needed,
      await play(browser, options, end, { answer, old: deploy === 'old page' }),
    );
  for (const answer of answers) report.rows.push(await row(answer, answer));
  // Only an app that loads the page again can do so for ever.
  const reloads = report.rows.find((r) => r.reloads > 0);
  report.rows.push(
    reloads
      ? await row('old page', reloads.deploy as '404' | 'page')
      : {
          ...report.rows[0]!,
          deploy: 'old page',
          outcome: 'unreached',
          why: 'the page never loaded again, so there was no loop to look for',
          findings: [],
        },
  );
  report.ok = report.rows.every(({ outcome }) => outcome === 'held');
  return report;
}

interface Played {
  files: string[];
  elsewhere: string[];
  kept: number;
  problems: string[];
  end: 'ready' | 'same page' | 'stuck' | 'loop' | 'late';
  missing: string[];
  /** Those of them that a page of HTML names, which the old tab fetched by script. */
  named: string[];
  /** Next.js met another build in an answer with page data. */
  met: boolean;
  reloads: number;
  recovered: boolean;
  again: boolean;
  /** What the old page still waited for when the time was up, by kind. */
  waited: string[];
  /** Why `open` failed, after it had worked before. */
  unopened: string | undefined;
  /** Why an action did not finish. */
  failed: string | undefined;
  /** The fields that lost their content, and how. */
  lost: string[];
  blank: boolean;
  news: boolean;
  screen: string | undefined;
}

async function play<Page extends OldTabPage>(
  browser: { newPage(): Promise<Page> },
  { open, action, recover, timeout = 5000, ...options }: OldTabOptions<Page>,
  end: number,
  deploy?: { answer: '404' | 'page'; old: boolean },
): Promise<Played> {
  const page = await browser.newPage();
  try {
    /** Every file the tab has asked for and not been refused. */
    const loaded = new Set<string>();
    const busy = new Set<Request>();
    let reloads = 0;
    let loadedAt = 0;
    /** Whether the host tells browsers not to guess what an answer is. */
    let nosniff = {};
    page.on('request', (request) => {
      loaded.add(request.url());
      busy.add(request);
    });
    page.on('requestfinished', (request) => busy.delete(request));
    page.on('requestfailed', (request) => {
      loaded.delete(request.url());
      busy.delete(request);
    });
    page.on('response', (response) => {
      const request = response.request();
      if (response.status() >= 400) loaded.delete(request.url());
      if (
        request.isNavigationRequest() &&
        request.frame() === page.mainFrame() &&
        // A redirect goes on, and these two leave the page where it is.
        ![204, 205, 301, 302, 303, 307, 308].includes(response.status()) &&
        !/^attachment/i.test(response.headers()['content-disposition'] ?? '')
      ) {
        const sniff = response.headers()['x-content-type-options'];
        nosniff = sniff ? { 'x-content-type-options': sniff } : {};
        reloads++;
        loadedAt = clock();
        // What the page before it asked for is over. This one has only begun.
        busy.clear();
        busy.add(request);
      }
    });

    /** Whether the page itself, or a script or stylesheet of it, is on its way. */
    const coming = () =>
      [...busy].some(
        (request) =>
          isCode(request) ||
          (request.isNavigationRequest() &&
            request.frame() === page.mainFrame()),
      );

    const arriving = async () => coming() || (await loading(page));

    let unopened: string | undefined;
    const opening = (async () => open(page))().catch((error) => {
      // It worked the first time, so this is no fault of the test to throw.
      if (!deploy) throw error;
      unopened = firstLine(error);
    });
    opening.catch(() => {}); // It may fail when its page is closed at the end.
    const opened =
      (await within(
        end - clock(),
        opening.then(() => true),
        false,
      )) && unopened === undefined;
    const { origin } = new URL(page.url());
    const ready = options.ready(page);
    const keep = [options.keep(page)].flat() as OldTabLocator[];
    // `open` has filled them, so only a slow machine makes this take long.
    const patient = () => Math.max(1000, Math.min(timeout, end - clock()));
    const before = opened
      ? await Promise.all(keep.map((field) => read(field, patient())))
      : [];
    const played: Played = {
      files: [],
      elsewhere: [],
      kept: keep.length,
      problems: [],
      end: 'late',
      missing: [],
      named: [],
      met: false,
      reloads: 0,
      recovered: false,
      again: false,
      waited: [],
      unopened,
      failed: undefined,
      lost: [],
      blank: false,
      news: false,
      screen: undefined,
    };
    if (opened && page.url() === 'about:blank') {
      played.problems.push(
        '`open` was over before any page was open. Does it return its promise? Write `open: async (page) => { await page.goto(…); }`.',
      );
      return played;
    }
    if (!opened) {
      if (!deploy)
        played.problems.push(
          `\`open\` did not finish within ${5 * timeout} ms, which is all the time there is. Give \`timeout\` and the test more.`,
        );
      return played;
    }
    if (await within(1000, ready.isVisible(), false))
      played.problems.push(
        '`ready` was on the screen before the action, so it cannot tell whether the action worked. Name something that only the action brings.',
      );
    if (before.some((value) => !value))
      played.problems.push(
        'A field in `keep` was empty or not on the page before the action, so there was nothing to lose. Fill it in `open`.',
      );
    if (played.problems.length) return played;

    const first = await look(page);
    const had = new Set(loaded);
    const fetched: Promise<string>[] = [];
    const missing = new Set<string>();
    reloads = 0;
    if (!deploy) {
      page.on('request', (request) => {
        // After a reload the tab is a new one.
        if (reloads || !isCode(request) || had.has(request.url())) return;
        const file = new URL(request.url());
        const own = file.origin === origin;
        const list = own ? played.files : played.elsewhere;
        const name = own ? file.pathname : file.origin + file.pathname;
        if (!list.includes(name)) list.push(name);
      });
    } else {
      if (!deploy.old)
        page.on('response', (response) => {
          if (
            !reloads &&
            ['fetch', 'xhr'].includes(response.request().resourceType()) &&
            /^text\/html/i.test(response.headers()['content-type'] ?? '')
          )
            fetched.push(response.text().catch(() => ''));
        });
      await page.route(
        (file) => file.origin === origin,
        (route) => {
          const request = route.request();
          const gone = (answer: '404' | 'page') =>
            route.fulfill({
              status: answer === '404' ? 404 : 200,
              headers: {
                'content-type': answer === '404' ? 'text/plain' : 'text/html',
                // The app's page comes with the headers it always has.
                ...nosniff,
                'cache-control': 'no-store',
                // WebKit gives this answer to the reloaded page too without it.
                vary: '*',
              },
              body:
                answer === '404'
                  ? 'Not found'
                  : '<!doctype html><title>App</title><div id="root"></div>',
            });
          if ((reloads && !deploy.old) || request.isNavigationRequest())
            return route.fallback();
          // Next.js, App Router: the answer with page data names its build, and
          // one of another build makes Next load the whole page. A page of HTML
          // does the same. test-old-tab/next compares it with two real builds.
          const headers = request.headers();
          if (headers['rsc'] && !headers['next-action']) {
            if (!headers['next-router-prefetch']) played.met = true;
            return gone('page');
          }
          if (!isCode(request) || had.has(request.url()))
            return route.fallback();
          missing.add(new URL(request.url()).pathname);
          return gone(deploy.answer);
        },
      );
    }

    // What the person does runs on its own: after a reload `ready` may come
    // without it, and a locator waits for its button by itself.
    const act = (what: (page: Page) => Promise<unknown>) => {
      const turn = { done: false, failed: 'it did not finish' };
      Promise.resolve()
        .then(() => what(page))
        .then(
          () => {
            turn.done = true;
            started = clock();
          },
          (error) => (turn.failed = firstLine(error)),
        );
      return turn;
    };
    let started = clock();
    let turn = act(action);
    let rescue: typeof turn | undefined;
    let unseen = '';
    let from = 0;
    let moved = 0;
    let since: number | undefined;
    for (let seen = 0; ; await sleep(25)) {
      const visible = await within(
        1000,
        ready.isVisible().catch((error) => {
          unseen = firstLine(error);
          return false;
        }),
        false,
      );
      const now = clock();
      if (seen !== reloads) since = undefined;
      seen = reloads;
      since = visible ? (since ?? now) : undefined;
      // Nothing is on its way any more, or only something that never ends.
      const rest = now - Math.max(started, loadedAt);
      const calm = rest >= CALM && (!busy.size || rest >= timeout / 2);
      // The old page has stopped once nothing of it was on its way for a whole
      // `timeout`: on a slow server a loop has long pauses. Until its `load`
      // event a page is on its way too, as some apps start only then.
      if (deploy?.old && (await arriving())) moved = now;
      const moving =
        deploy?.old && now - Math.max(started, loadedAt, moved) < timeout;
      if (reloads - from >= LOOP) played.end = 'loop';
      // In the old tab itself `ready` proves nothing, so a reload may still come.
      // On the old page it never does: that one is about whether the reloads stop.
      else if (
        since &&
        now - since >= CALM &&
        (!deploy || (reloads && !deploy.old))
      )
        played.end = 'ready';
      else if (now >= end) played.end = 'late';
      // What is there in time may take its moment after it.
      else if (!moving && now - started >= timeout + (since ? CALM : 0))
        played.end = visible && !reloads ? 'same page' : 'stuck';
      else {
        if (!deploy || visible || !calm) continue;
        if (reloads > from && !played.again) {
          // The page is back, and the person does it again.
          played.again = true;
          from = reloads;
          started = now;
          turn = act(action);
        } else if (recover && !reloads) rescue ??= act(recover);
        continue;
      }
      break;
    }
    // `ready` can come from the reload itself, before the second try is done.
    if (played.end === 'ready' && !turn.done) played.again = false;
    played.recovered = !!rescue?.done;
    if (deploy?.old && played.end === 'late' && (await arriving()))
      played.waited = [
        ...new Set([...busy].map((r) => r.resourceType())),
      ].filter((type) => PARTS.includes(type));
    if (!turn.done) played.failed = turn.failed;
    played.reloads = reloads;
    played.missing = [...missing];
    const pages = await within(1000, Promise.all(fetched), []);
    played.named = played.missing.filter((file) =>
      pages.some((html) => names(html, file)),
    );

    // A draft may be put back a moment after the page.
    const patience = Math.min(end, clock() + (deploy?.old ? 0 : 1000));
    const readAll = () =>
      Promise.all(
        keep.map(async (field) => {
          const value = await read(field, 1000);
          // On a slow machine it can be there and not have answered yet.
          return value === undefined &&
            (await within(2000, field.isVisible(), false).catch(() => false))
            ? read(field, patient())
            : value;
        }),
      );
    let after = await readAll();
    while (after.some((v, i) => v !== before[i]) && clock() < patience) {
      await sleep(50);
      after = await readAll();
    }
    played.lost = before.flatMap((was, i) =>
      after[i] === was
        ? []
        : `${nameOf(keep[i]!, i)} ${after[i] === undefined ? 'is not on the page any more' : after[i] ? 'has other content now' : 'is empty now'}`,
    );
    const last = await look(page);
    played.blank = last.blank;
    const news = last.lines.filter((line) => !first.lines.includes(line));
    played.news = news.length > 0;
    if (options.screen) played.screen = news.join(' ');

    if (!deploy) {
      const { files, elsewhere, problems } = played;
      if (played.end !== 'ready')
        problems.push(
          `Without any deploy, \`ready\` did not come within ${timeout} ms${played.failed ? `, and the action failed: ${played.failed}` : unseen ? `: ${unseen}` : ''}.`,
        );
      else if (played.lost.length)
        problems.push(
          'A field in `keep` lost its content without any deploy. If the action leaves the form behind, use `keep: () => []`.',
        );
      else if (await worker(page))
        problems.push(
          "A service worker answers for this page, and it may hold the files. Block it in the test, with `serviceWorkers: 'block'` in Playwright's `use`.",
        );
      else if (!files.length)
        problems.push(
          elsewhere.length
            ? `Nothing was tested. Every file the action loads is on another origin than the page, ${origin}, and only files of its own origin go missing: ${elsewhere.join(', ')}. Test a build that serves its own files.`
            : reloads
              ? 'Nothing was tested. The action loads a whole new page, and with it the new build.'
              : 'Nothing was tested. The action loads no script or stylesheet that the tab did not have already, such as from a preload or a prefetch.',
        );
    }
    return played;
  } finally {
    await within(
      1000,
      page.close().catch(() => {}),
      undefined,
    );
  }
}

/** The lines on the screen. A page that is just loading is asked again. */
async function look(page: OldTabPage) {
  const nothing = { lines: [] as string[], blank: false };
  for (let i = 0; i < 5; i++) {
    try {
      const seen: Promise<typeof nothing> = page.evaluate(() => {
        const lines = document.body.innerText
          .split('\n')
          .map((line) => line.replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        const all = (what: string) => [...document.querySelectorAll(what)];
        return {
          lines,
          blank:
            !lines.length &&
            !all(
              'img, svg, canvas, video, iframe, input, textarea, select, button',
            ).some((e) => e.getClientRects().length),
        };
      });
      return await within(1000, seen, nothing);
    } catch {
      await sleep(50);
    }
  }
  return nothing;
}

/** Whether the page is not all there yet, or cannot say. */
const loading = (page: OldTabPage): Promise<boolean> =>
  within(
    1000,
    page.evaluate(() => document.readyState !== 'complete'),
    true,
  ).catch(() => true);

const worker = (page: OldTabPage): Promise<boolean> =>
  within(
    1000,
    page.evaluate(
      async () =>
        !!(await navigator.serviceWorker?.getRegistrations().catch(() => []))
          ?.length,
    ),
    false,
  );

function judge(
  deploy: OldTabDeploy,
  needed: ReadonlySet<string>,
  played: Played,
): OldTabRow {
  const { end, reloads, missing } = played;
  const findings: OldTabFinding[] = [];
  const find = (kind: OldTabFinding['kind'], message: string) =>
    findings.push({ kind, message });
  const loads = `the page loaded again ${reloads === 1 ? 'once' : `${reloads} times`}`;
  let why: string | undefined;
  if (played.unopened !== undefined)
    why = `\`open\` worked before, and failed this time: ${played.unopened}`;
  else if (played.problems.length)
    why = `this visit did not begin as the first one did. ${played.problems[0]}`;
  else if (end === 'late')
    // Only the kind: the address of a page or a picture can be private.
    why = played.waited.length
      ? `there was no time left, and the page was still loading, so it may load again. It waited for: ${played.waited.join(', ')}. Give \`timeout\` and the test more, or answer that request in the test if it never ends`
      : 'there was no time left. Give `timeout` and the test more';
  else if (!played.met && !missing.some((file) => needed.has(file)))
    why = missing.length
      ? `the old tab asked for ${missing.join(', ')}, but for none of the files the action loads`
      : 'the old tab asked for no missing file';
  else if (played.named.length)
    why = `the old tab fetched a page of HTML by script, and it names ${played.named.join(', ')}. The page of a new version would name files of its own, and one build cannot show that`;
  else if (end === 'same page')
    why =
      '`ready` came although its files were missing and the page never loaded again. Is it on the error screen too, or there before its files?';
  if (!why) {
    if (end === 'loop') find('loop', `${loads} by itself, and did not stop`);
    if (deploy !== 'old page') {
      if (end === 'stuck')
        find(
          'stuck',
          `${reloads ? `${loads}, but` : 'the page did not load again, and'} \`ready\` never came${played.again && played.failed ? `. The action failed the second time: ${played.failed}` : ''}`,
        );
      if (end !== 'loop') for (const field of played.lost) find('lost', field);
    }
    if (played.blank && end !== 'loop')
      find('blank', 'there is nothing on the screen');
  }
  return {
    deploy,
    outcome: why ? 'unreached' : findings.length ? 'broken' : 'held',
    ...(why ? { why } : {}),
    findings,
    missing,
    reloads,
    recovered: played.recovered,
    again: played.again,
    ...newText(played),
  };
}

const newText = ({ news, screen }: Played) => ({
  news,
  ...(screen === undefined ? {} : { screen }),
});
