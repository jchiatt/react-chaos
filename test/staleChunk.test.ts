import { describe, expect, test, vi } from 'vitest';
import {
  runStaleChunk,
  type StaleChunkPage,
  type StaleChunkRoute,
} from '../src/experiment';

const CHUNK = '/assets/panel-abc123.js';

/** A tiny stand-in for the parts of Playwright's Page the runner uses. */
function fakePage() {
  const handlers = new Map<string | RegExp, (route: StaleChunkRoute) => unknown>();
  const listeners = new Map<string, Set<(arg: any) => void>>();
  let mainFrame: object;
  const page: StaleChunkPage = {
    route(matcher, handler) {
      handlers.set(matcher, handler);
    },
    unroute(matcher, handler) {
      if (!handler || handlers.get(matcher) === handler) handlers.delete(matcher);
    },
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off(event, handler) {
      listeners.get(event)?.delete(handler);
    },
    mainFrame: () => mainFrame,
  };
  mainFrame = {};
  return {
    page,
    routed: () => handlers.size,
    navigate(frame: unknown = mainFrame) {
      for (const handler of listeners.get('framenavigated') ?? []) handler(frame);
    },
    async request(url = CHUNK) {
      const matcher = [...handlers.keys()].find((key) =>
        typeof key === 'string' ? key === url : key.test(url),
      );
      if (!matcher) throw new Error(`nothing routes ${url}`);
      let status: number | undefined;
      await handlers.get(matcher)!({
        request: () => ({ url: () => url }),
        fulfill: (response) => {
          status = response.status;
        },
      });
      return status;
    },
  };
}

describe('runStaleChunk', () => {
  test('reports a missing lazy chunk that leaves the draft and a retry in place', async () => {
    const fake = fakePage();
    let draft = '';
    let visible = false;
    const report = await runStaleChunk({
      page: fake.page,
      asset: CHUNK,
      prepare: () => {
        draft = 'Keep this draft';
      },
      trigger: async () => {
        expect(await fake.request()).toBe(404);
        visible = true;
      },
      settle: () => {},
      draft: { expected: 'Keep this draft', read: () => draft },
      retry: {
        find: () => visible,
        run: async () => {},
        recovered: () => visible,
      },
    });
    expect(report).toMatchObject({
      ok: true,
      exercised: true,
      status: 404,
      requests: [CHUNK],
      reloads: 0,
      draft: { expected: 'Keep this draft', value: 'Keep this draft', kept: true },
      retry: { found: true, recovered: true },
      problems: [],
    });
    expect(fake.routed()).toBe(0);
  });

  test('a cached or prefetched chunk is not a passing experiment', async () => {
    const fake = fakePage();
    const report = await runStaleChunk({
      page: fake.page,
      asset: CHUNK,
      trigger: async () => {},
      settle: () => {},
      timeoutMs: 0,
    });
    expect(report.exercised).toBe(false);
    expect(report.ok).toBe(false);
    expect(report.problems.join('\n')).toMatch(/fault not exercised/);
  });

  test('fills the draft check and keeps the control case clean', async () => {
    const fake = fakePage();
    let draft = '';
    let shown = false;
    const report = await runStaleChunk({
      page: fake.page,
      asset: /\/assets\/panel-.*\.js$/,
      prepare: () => {
        draft = 'Keep this draft';
      },
      trigger: async () => {
        draft = '';
        shown = true;
        await fake.request();
      },
      settle: () => {},
      draft: { expected: 'Keep this draft', read: () => draft },
      retry: { find: () => shown },
    });
    expect(report.ok).toBe(false);
    expect(report.draft?.kept).toBe(false);
    expect(report.problems.join('\n')).toMatch(/draft was lost/);
  });

  test('reports a reload loop but allows one full reload', async () => {
    const one = fakePage();
    const first = await runStaleChunk({
      page: one.page,
      asset: CHUNK,
      trigger: async () => {
        one.navigate();
        await one.request();
      },
      settle: () => {},
    });
    expect(first.reloads).toBe(1);
    expect(first.ok).toBe(true);

    const two = fakePage();
    const second = await runStaleChunk({
      page: two.page,
      asset: CHUNK,
      trigger: async () => {
        two.navigate();
        two.navigate();
        await two.request();
      },
      settle: () => {},
    });
    expect(second.reloads).toBe(2);
    expect(second.ok).toBe(false);
    expect(second.problems.join('\n')).toMatch(/reload loop/);
  });

  test('restores routing when the trigger throws', async () => {
    const fake = fakePage();
    await expect(
      runStaleChunk({
        page: fake.page,
        asset: CHUNK,
        trigger: () => {
          throw new Error('click failed');
        },
        settle: () => {},
      }),
    ).rejects.toThrow('click failed');
    expect(fake.routed()).toBe(0);
  });

  test('waits for a request that arrives after the click', async () => {
    const fake = fakePage();
    const page = fake.page;
    const waited = vi.fn();
    page.waitForTimeout = async () => {
      waited();
      if (waited.mock.calls.length === 2) await fake.request();
    };
    const report = await runStaleChunk({
      page,
      asset: CHUNK,
      trigger: async () => {},
      timeoutMs: 100,
    });
    expect(report.exercised).toBe(true);
    expect(report.ok).toBe(true);
    expect(waited).toHaveBeenCalled();
  });
});
