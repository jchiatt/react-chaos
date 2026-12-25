// Final review findings on PR #74 (02e5218), each as the behaviour it should
// have, in Chromium and Firefox.
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useForm } from 'react-hook-form';
import { afterEach, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { z } from 'zod';
import {
  fuzzForm,
  vitestDriver,
  type FormFuzzOptions,
  type FormFuzzReport,
} from '../src/forms';

const browserCommands = commands as unknown as {
  armIntercept(): Promise<void>;
  interceptedRequests(): Promise<string[]>;
};
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

type Form = HTMLFormElement & Record<string, HTMLInputElement>;

/** A plain form rebuilt on reset; `handle` runs in onsubmit and returns the payload. */
function plain({
  html = '<input name="x">',
  attributes = '',
  handle,
  ...rest
}: {
  html?: string;
  attributes?: string;
  handle: (form: Form, event: SubmitEvent) => unknown;
} & Partial<FormFuzzOptions>): FormFuzzOptions {
  const host = document.body.appendChild(document.createElement('div'));
  cleanups.push(() => host.remove());
  let sent: unknown;
  let form: Form;
  const reset = () => {
    host.innerHTML = `<iframe name="sink" hidden></iframe><form ${attributes}>${html}<button>Save</button></form>`;
    form = host.querySelector('form') as Form;
    form.onsubmit = (event) => {
      const result = handle(form, event);
      if (result !== undefined) sent = result;
    };
  };
  reset();
  return {
    seed: 'final',
    schema: z.object({ x: z.string() }),
    valid: { x: 'Ann' },
    only: ['x/quotes'],
    shrink: false,
    driver: vitestDriver(commands),
    form: () => form,
    reset,
    sent: () => sent,
    ...rest,
  };
}

/** A React form, remounted on reset. */
function react(
  Form: (props: { push: (values: unknown) => void }) => React.ReactElement,
  options: Partial<FormFuzzOptions>,
): FormFuzzOptions {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  cleanups.push(() => {
    root.unmount();
    box.remove();
  });
  let key = 0;
  let sent: unknown;
  const reset = () =>
    flushSync(() =>
      root.render(<Form key={++key} push={(values) => (sent = values)} />),
    );
  reset();
  return {
    seed: 'final',
    schema: z.object({ x: z.string() }),
    valid: { x: 'Ann' },
    only: ['x/quotes', 'x/braces'],
    shrink: false,
    driver: vitestDriver(commands),
    form: () => box.querySelector('form'),
    reset,
    sent: () => sent,
    ...options,
  };
}

const passes = (report: FormFuzzReport) => {
  expect(report.problems).toEqual([]);
  expect(report.findings).toEqual([]);
  expect(report.ok).toBe(true);
  expect(report.cases.length).toBeGreaterThan(0);
};

it('overlapping runs install the submit guard once and restore it once, after the last', async () => {
  const proto = HTMLFormElement.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, 'submit')!;
  const gate = () => {
    let open!: () => void;
    let started!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    const began = new Promise<void>((resolve) => (started = resolve));
    return { open, opened, started, began };
  };
  const a = gate();
  const b = gate();
  const run = (g: ReturnType<typeof gate>) =>
    fuzzForm({
      ...plain({ handle: (_f, e) => (e.preventDefault(), { x: 'Ann' }) }),
      form: () => null,
      reset: async () => {
        g.started();
        await g.opened;
      },
    });
  try {
    const first = run(a);
    await a.began;
    const second = run(b);
    await b.began;
    a.open();
    await first;
    // B is still running: its guard must still be in place.
    expect(proto.submit).not.toBe(original.value);
    b.open();
    await second;
    expect(Object.getOwnPropertyDescriptor(proto, 'submit')).toEqual(original);
  } finally {
    Object.defineProperty(proto, 'submit', original);
  }
});

it('a React 19 client action runs under the fuzzer', async () => {
  let calls = 0;
  function Form({ push }: { push: (values: unknown) => void }) {
    return (
      <form
        action={(data) => {
          calls++;
          push(Object.fromEntries(data));
        }}
      >
        <input name="x" />
        <button type="submit">Go</button>
      </form>
    );
  }
  const report = await fuzzForm(react(Form, {}));
  passes(report);
  expect(calls).toBeGreaterThanOrEqual(3); // the baseline and both cases
});

it('a react-hook-form form runs under the fuzzer', async () => {
  function Form({ push }: { push: (values: unknown) => void }) {
    const {
      register,
      handleSubmit,
      formState: { errors },
    } = useForm<{ x: string }>();
    return (
      <form noValidate onSubmit={handleSubmit(push)}>
        <input
          {...register('x', { required: 'Required' })}
          aria-invalid={errors.x ? true : undefined}
          aria-describedby="why"
        />
        <span id="why">{errors.x?.message}</span>
        <button>Save</button>
      </form>
    );
  }
  const report = await fuzzForm(
    react(Form, {
      schema: z.object({ x: z.string().min(1) }),
      only: ['x/empty', 'x/braces'],
      // RHF validates asynchronously before it calls the handler.
      settle: () => wait(50),
    }),
  );
  passes(report);
});

it('a plain onSubmit that prevents the default runs normally', async () => {
  const report = await fuzzForm(
    plain({
      handle: (form, event) => (event.preventDefault(), { x: form.x.value }),
    }),
  );
  passes(report);
});

it('a handler that skips already-cancelled submits still sees them uncancelled', async () => {
  const report = await fuzzForm(
    plain({
      handle: (form, event) => {
        if (event.defaultPrevented) return undefined;
        event.preventDefault();
        return { x: form.x.value };
      },
    }),
  );
  passes(report);
});

it('no native POST leaves the page, even when a handler stops propagation', async () => {
  await browserCommands.armIntercept();
  const action =
    'method="post" target="sink" action="/__form_fuzz_intercept__"';
  const bare = await fuzzForm(
    plain({
      attributes: action,
      handle: () => undefined,
      sent: () => undefined,
    }),
  );
  const stopped = await fuzzForm(
    plain({
      attributes: action,
      handle: (_form, event) => (event.stopPropagation(), undefined),
      sent: () => undefined,
    }),
  );
  const direct = await fuzzForm(
    plain({
      attributes: action,
      handle: (form, event) => (
        event.preventDefault(),
        form.submit(),
        undefined
      ),
      sent: () => undefined,
    }),
  );
  await wait(300);
  expect(await browserCommands.interceptedRequests()).toEqual([]);
  expect(bare.problems[0]).toMatch(
    /submitted natively \(POST to \/__form_fuzz_intercept__\)/,
  );
  expect(stopped.problems[0]).toMatch(/submitted natively/);
  expect(direct.problems[0]).toMatch(/through form\.submit\(\)/);
});

it('an extra outgoing payload key is a mismatch, in parsed and raw modes', async () => {
  for (const payload of ['parsed', 'raw'] as const) {
    const report = await fuzzForm(
      plain({
        payload,
        handle: (form, event) => {
          event.preventDefault();
          const x = form.x.value;
          return x === 'Ann' ? { x } : { x, debugValue: 'should not be sent' };
        },
      }),
    );
    expect(report.findings, payload).toEqual([
      expect.objectContaining({
        kind: 'payload-mismatch',
        message:
          'the form submitted "should not be sent" for "debugValue", which the contract does not have',
      }),
    ]);
  }
});

it('an extra key in the baseline payload is a problem, and ignore exempts it', async () => {
  const handle = (form: Form, event: SubmitEvent) => (
    event.preventDefault(),
    { x: form.x.value, token: 'abc' }
  );
  const report = await fuzzForm(plain({ handle }));
  expect(report.problems[0]).toMatch(/"token"/);
  const ignored = await fuzzForm(plain({ handle, ignore: ['token'] }));
  passes(ignored);
});
