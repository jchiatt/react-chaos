import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode, useState, type ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  Chaos,
  ChaosError,
  ChaosProvider,
  shouldFail,
  useChaos,
  withChaos,
} from '../src';

// React logs every error a boundary catches; keep the test output readable.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const caught: unknown[] = [];
function Boundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={<p>fallback</p>}
      onError={(error) => caught.push(error)}
    >
      {children}
    </ErrorBoundary>
  );
}

// Fixed ids for seed 'strict' at p = 0.5, checked below so a regression in
// shouldFail fails loudly instead of silently changing what the test covers.
const STRICT_IDS = { pass: 'c-0', fail: 'c-2' } as const;

describe('decisions agree across renders', () => {
  test('the fixed ids decide as expected', () => {
    expect(
      shouldFail({ seed: 'strict', id: STRICT_IDS.pass, probability: 0.5 }),
    ).toBe(false);
    expect(
      shouldFail({ seed: 'strict', id: STRICT_IDS.fail, probability: 0.5 }),
    ).toBe(true);
  });

  test.each([true, false])(
    'StrictMode, retries and re-renders agree when the decision is fail=%s',
    (fail) => {
      const id = fail ? STRICT_IDS.fail : STRICT_IDS.pass;
      let renders = 0;
      function Probe() {
        renders++;
        useChaos({ id, probability: 0.5 });
        return <p>content</p>;
      }
      function App() {
        const [count, setCount] = useState(0);
        return (
          <>
            <button onClick={() => setCount(count + 1)}>clicked {count}</button>
            <Boundary>
              <Probe />
            </Boundary>
          </>
        );
      }
      render(
        <StrictMode>
          <ChaosProvider enabled seed="strict">
            <App />
          </ChaosProvider>
        </StrictMode>,
      );
      expect(renders).toBeGreaterThan(1); // StrictMode, and React's retry on error
      for (let i = 0; i < 20; i++) {
        act(() => screen.getByRole('button').click());
        expect(
          screen.queryByText(fail ? 'fallback' : 'content'),
        ).not.toBeNull();
        expect(screen.queryByText(fail ? 'content' : 'fallback')).toBeNull();
      }
    },
  );

  test('renders never call Math.random when a seed is set', () => {
    const random = vi.spyOn(Math, 'random');
    render(
      <ChaosProvider enabled seed="no-dice">
        {Array.from({ length: 50 }, (_, i) => (
          <Boundary key={i}>
            <Chaos id={`c-${i}`}>content</Chaos>
          </Boundary>
        ))}
      </ChaosProvider>,
    );
    expect(random).not.toHaveBeenCalled();
  });

  // A lone component that throws is rendered again before React shows the
  // fallback. With a coin flip per render that made the fallback show with
  // probability p² (about 0.24 at p = 0.5 when measured), and StrictMode
  // pushed it to about 0.56. A pure decision keeps it at p.
  test.each([false, true])(
    'a lone component fails exactly as decided, so the share is p (StrictMode: %s)',
    (strict) => {
      const probability = 0.5;
      const count = 400;
      let failed = 0;
      let expected = 0;
      for (let i = 0; i < count; i++) {
        const id = `share-${i}`;
        const tree = (
          <ChaosProvider enabled seed="share" probability={probability}>
            <Boundary>
              <Chaos id={id}>content</Chaos>
            </Boundary>
          </ChaosProvider>
        );
        const { container } = render(
          strict ? <StrictMode>{tree}</StrictMode> : tree,
        );
        const fails = shouldFail({ seed: 'share', id, probability });
        expect(container.textContent).toBe(fails ? 'fallback' : 'content');
        if (container.textContent === 'fallback') failed++;
        if (fails) expected++;
        cleanup();
      }
      expect(failed).toBe(expected);
      expect(Math.abs(failed / count - probability)).toBeLessThan(0.07);
    },
  );

  test('the same seed replays the same failures and a new seed rerolls', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `replay-${i}`);
    const failures = (seed: string) => {
      const { container, unmount } = render(
        <ChaosProvider enabled seed={seed}>
          {ids.map((id) => (
            <div key={id} data-id={id}>
              <Boundary>
                <Chaos id={id}>content</Chaos>
              </Boundary>
            </div>
          ))}
        </ChaosProvider>,
      );
      const failed = [...container.querySelectorAll('[data-id]')]
        .filter((el) => el.textContent === 'fallback')
        .map((el) => el.getAttribute('data-id'));
      unmount();
      return failed;
    };
    expect(failures('one')).toEqual(failures('one'));
    expect(failures('one')).not.toEqual(failures('two'));
  });
});

describe('switching chaos on and off', () => {
  test('is off by default, even at probability 1', () => {
    render(
      <Chaos id="off" probability={1}>
        content
      </Chaos>,
    );
    expect(screen.getByText('content')).toBeTruthy();
  });

  test('the provider turns it on and the option overrides the provider', () => {
    render(
      <ChaosProvider enabled probability={1}>
        <Boundary>
          <Chaos id="on">on</Chaos>
        </Boundary>
        <Boundary>
          <Chaos id="opted-out" enabled={false}>
            opted out
          </Chaos>
        </Boundary>
      </ChaosProvider>,
    );
    expect(screen.queryByText('on')).toBeNull();
    expect(screen.getByText('fallback')).toBeTruthy();
    expect(screen.getByText('opted out')).toBeTruthy();
  });

  test('an option can turn it on without a provider', () => {
    render(
      <Boundary>
        <Chaos id="forced" enabled probability={1}>
          content
        </Chaos>
      </Boundary>,
    );
    expect(screen.getByText('fallback')).toBeTruthy();
  });

  test('a nested provider inherits what it does not set', () => {
    render(
      <ChaosProvider enabled seed="outer">
        <ChaosProvider probability={1}>
          <Boundary>
            <Chaos id="nested">content</Chaos>
          </Boundary>
        </ChaosProvider>
      </ChaosProvider>,
    );
    expect(screen.getByText('fallback')).toBeTruthy();
  });
});

describe('the thrown error', () => {
  test('is a ChaosError carrying seed, id and probability', () => {
    caught.length = 0;
    render(
      <ChaosProvider enabled seed="evidence">
        <Boundary>
          <Chaos id="checkout" probability={1} message="boom">
            content
          </Chaos>
        </Boundary>
      </ChaosProvider>,
    );
    const error = caught[0];
    expect(error).toBeInstanceOf(ChaosError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: 'ChaosError',
      message: 'boom',
      seed: 'evidence',
      id: 'checkout',
      probability: 1,
    });
  });

  test('level maps to level / 10 and probability wins over level', () => {
    caught.length = 0;
    render(
      <ChaosProvider enabled>
        <Boundary>
          <Chaos id="by-level" level={10}>
            a
          </Chaos>
        </Boundary>
        <Boundary>
          <Chaos id="probability-wins" level={10} probability={0}>
            b
          </Chaos>
        </Boundary>
      </ChaosProvider>,
    );
    expect(caught).toHaveLength(1);
    expect(caught[0]).toMatchObject({ id: 'by-level', probability: 1 });
    expect(screen.getByText('b')).toBeTruthy();
  });

  test('an out-of-range level is a RangeError, not chaos', () => {
    caught.length = 0;
    render(
      <ChaosProvider enabled>
        <Boundary>
          <Chaos id="typo" level={50}>
            content
          </Chaos>
        </Boundary>
      </ChaosProvider>,
    );
    expect(caught[0]).toBeInstanceOf(RangeError);
  });

  test.each([2, -1, NaN])(
    'probability %s is a RangeError, as it is from shouldFail',
    (probability) => {
      caught.length = 0;
      render(
        <ChaosProvider enabled>
          <Boundary>
            <Chaos id="bad" probability={probability}>
              content
            </Chaos>
          </Boundary>
        </ChaosProvider>,
      );
      expect(caught[0]).toBeInstanceOf(RangeError);
      expect(() => shouldFail({ seed: 's', id: 'bad', probability })).toThrow(
        RangeError,
      );
    },
  );

  // Plain JavaScript has no types to stop `probability="0.5"`. What 2.0.0 made
  // of each value holds for every 2.x release, wherever the value is given.
  test.each<[string, object, number]>([
    ['probability="0.5"', { probability: '0.5' }, 0.5],
    ['probability="0"', { probability: '0' }, 0],
    ['a bare probability (true)', { probability: true }, 1],
    ['probability={false}', { probability: false }, 0],
    ['probability=""', { probability: '' }, 0],
    ['probability={null}, so the default', { probability: null }, 0.5],
    ['level="5"', { level: '5' }, 0.5],
    ['a bare level (true)', { level: true }, 0.1],
    ['level={null}', { level: null }, 0],
  ])('%s decides as in 2.0.0', (_, options, probability) => {
    const Null = () => null;
    const Hooked = (props: { id: string }) => {
      useChaos({ ...props, ...options });
      return null;
    };
    for (let i = 0; i < 40; i++) {
      const id = `js-${i}`;
      const Wrapped = withChaos(Null, { id, ...options });
      const sites = [
        <Chaos id={id} {...options} />,
        <Hooked id={id} />,
        <Wrapped />,
      ];
      const { container } = render(
        <ChaosProvider enabled seed="js">
          {sites.map((site, n) => (
            <Boundary key={n}>{site}</Boundary>
          ))}
          {'probability' in options && (
            <ChaosProvider {...(options as object)}>
              <Boundary>
                <Chaos id={id} />
              </Boundary>
            </ChaosProvider>
          )}
        </ChaosProvider>,
      );
      const fails = shouldFail({ seed: 'js', id, probability });
      const count = 'probability' in options ? 4 : 3;
      expect(container.textContent).toBe(fails ? 'fallback'.repeat(count) : '');
      cleanup();
    }
  });

  test.each([{ probability: 'abc' }, { probability: '2' }, { level: '11' }])(
    '%j is a RangeError, as in 2.0.0',
    (options) => {
      caught.length = 0;
      render(
        <Boundary>
          <Chaos id="x" enabled {...(options as object)} />
        </Boundary>,
      );
      expect(caught[0]).toBeInstanceOf(RangeError);
    },
  );

  test('an empty seed is a seed, not a request for a random one', () => {
    caught.length = 0;
    const random = vi.spyOn(Math, 'random');
    render(
      <ChaosProvider enabled seed="outer">
        <ChaosProvider seed="">
          <Boundary>
            <Chaos id="empty-seed" probability={1}>
              content
            </Chaos>
          </Boundary>
        </ChaosProvider>
      </ChaosProvider>,
    );
    expect(random).not.toHaveBeenCalled();
    expect(caught[0]).toMatchObject({ name: 'ChaosError', seed: '' });
  });
});

describe('withChaos', () => {
  function Card({ title }: { title: string }) {
    return <p>{title}</p>;
  }

  test('passes props through and is named withChaos(Name)', () => {
    const ChaoticCard = withChaos(Card);
    expect(ChaoticCard.displayName).toBe('withChaos(Card)');
    render(<ChaoticCard title="hello" />);
    expect(screen.getByText('hello')).toBeTruthy();
  });

  test('uses the component name as the id unless one is given', () => {
    caught.length = 0;
    const ByName = withChaos(Card, { probability: 1 });
    const ById = withChaos(Card, { probability: 1, id: 'card-v2' });
    render(
      <ChaosProvider enabled seed="ids">
        <Boundary>
          <ByName title="a" />
        </Boundary>
        <Boundary>
          <ById title="b" />
        </Boundary>
      </ChaosProvider>,
    );
    expect(caught.map((e) => (e as ChaosError).id)).toEqual([
      'Card',
      'card-v2',
    ]);
  });

  test('returns the component untouched when enabled is false', () => {
    expect(withChaos(Card, { enabled: false })).toBe(Card);
  });

  test('is silent while chaos is off, and hints once at an id when it is on', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Anonymous = withChaos(() => <p>anonymous</p>);
    render(<Anonymous />);
    expect(warn).not.toHaveBeenCalled();
    render(
      <StrictMode>
        <ChaosProvider enabled probability={0}>
          <Anonymous />
          <Anonymous />
        </ChaosProvider>
      </StrictMode>,
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`id`');
    const Named = withChaos(() => null, { id: 'named' });
    render(
      <ChaosProvider enabled probability={0}>
        <Named />
        <Card title="c" />
      </ChaosProvider>,
    );
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Raw ESM in a browser has no `process`; chaos must not touch it.
  test('wraps and renders when there is no process global', () => {
    const saved = globalThis.process;
    // @ts-expect-error simulate a browser without a process shim
    delete globalThis.process;
    try {
      const Anonymous = withChaos(() => <p>no process</p>);
      expect(globalThis.process).toBeUndefined();
      render(<Anonymous />);
      render(
        <ChaosProvider enabled probability={0}>
          <Anonymous />
        </ChaosProvider>,
      );
    } finally {
      globalThis.process = saved;
    }
    expect(screen.getAllByText('no process')).toHaveLength(2);
  });
});
