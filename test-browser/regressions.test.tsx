// Review findings on PR #74, each as the behaviour it should have. Plain DOM
// forms, so each one shows exactly the browser behaviour in question.
import { afterEach, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { z } from 'zod';
import {
  formatFormFuzz,
  fuzzForm,
  vitestDriver,
  type FormFuzzOptions,
} from '../src/forms';

const driver = () => vitestDriver(commands);
const browserCommands = commands as unknown as {
  armIntercept(): Promise<void>;
  interceptedRequests(): Promise<string[]>;
};
let host: HTMLElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

type Form = HTMLFormElement & Record<string, HTMLInputElement>;

/** A plain form, rebuilt on reset. `submit` returns the payload, or undefined to block. */
function setup({
  html = '<input name="x"><i id="err"></i>',
  schema = z.object({ x: z.string() }) as FormFuzzOptions['schema'],
  valid = { x: 'Ann' } as Record<string, unknown>,
  init = (_form: Form) => {},
  handle = (form: Form): unknown => Object.fromEntries(new FormData(form)),
  only = ['x/quotes'],
  ...rest
}: Partial<{
  html: string;
  schema: FormFuzzOptions['schema'];
  valid: Record<string, unknown>;
  init: (form: Form) => void;
  handle: (form: Form) => unknown;
  only: string[];
}> &
  Partial<FormFuzzOptions> = {}): FormFuzzOptions {
  host = document.body.appendChild(document.createElement('div'));
  let sent: unknown;
  let form: Form;
  const reset = () => {
    host!.innerHTML = `<form>${html}<button>Save</button></form>`;
    form = host!.querySelector('form') as Form;
    init(form);
    form.onsubmit = (event) => {
      event.preventDefault();
      const result = handle(form);
      if (result !== undefined) sent = result;
    };
  };
  reset();
  return {
    seed: 'review',
    schema,
    valid,
    only,
    driver: driver(),
    form: () => form,
    reset,
    sent: () => sent,
    shrink: false,
    ...rest,
  };
}

it('P0: never lets a native form post leave the page, and says so', async () => {
  await browserCommands.armIntercept();
  host = document.body.appendChild(document.createElement('div'));
  host.innerHTML =
    '<iframe name="sink" hidden></iframe><form method="post" target="sink" action="/__form_fuzz_intercept__"><input name="x"><button>Save</button></form>';
  const report = await fuzzForm({
    seed: 'review',
    schema: z.object({ x: z.string() }),
    valid: { x: 'Ann' },
    driver: driver(),
    form: host.querySelector('form')!,
    sent: () => undefined,
  });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(await browserCommands.interceptedRequests()).toEqual([]);
  expect(report.ok).toBe(false);
  expect(report.problems[0]).toMatch(/submitted natively.*blocked/);
});

it('P1: a root refinement that refuses the value is a refusal, not a success', async () => {
  const schema = z
    .object({ x: z.string() })
    .refine((o) => o.x !== '', { message: 'A name is required' });
  const report = await fuzzForm(
    setup({
      schema,
      only: ['x/empty'],
      handle: (form) => {
        const raw = Object.fromEntries(new FormData(form));
        if (schema.safeParse(raw).success) return raw;
        form.x.setAttribute('aria-invalid', 'true');
        form.x.setAttribute('aria-describedby', 'err');
        form.querySelector('i')!.textContent = 'A name is required';
        return undefined;
      },
    }),
  );
  expect(report.cases[0]!.schema.dom).toMatchObject({
    ok: false,
    issues: ['A name is required'],
  });
  expect(report.findings).toEqual([]);
  expect(report.ok).toBe(true);
});

it('P1: an issue the schema files under a sibling is a refusal, judged on that sibling', async () => {
  const schema = z
    .object({ x: z.string(), confirm: z.string() })
    .refine((o) => o.x === o.confirm, {
      path: ['confirm'],
      message: 'Must match',
    });
  const report = await fuzzForm(
    setup({
      schema,
      html: '<input name="x"><input name="confirm"><i id="err"></i>',
      valid: { x: 'Ann', confirm: 'Ann' },
      handle: (form) => {
        const raw = Object.fromEntries(new FormData(form));
        if (schema.safeParse(raw).success) return raw;
        form.confirm.setAttribute('aria-invalid', 'true');
        form.confirm.setAttribute('aria-describedby', 'err');
        form.querySelector('i')!.textContent = 'Must match';
        return undefined;
      },
    }),
  );
  expect(report.cases[0]!.schema.dom.ok).toBe(false);
  expect(report.findings).toEqual([]);
});

it('P1: a disabled submit button is the form refusing, not a crash of the run', async () => {
  const report = await fuzzForm(
    setup({
      schema: z.object({ x: z.string().min(1) }),
      only: ['x/empty'],
      init: (form) => {
        const change = () => {
          const bad = !form.x.value;
          form.querySelector('button')!.disabled = bad;
          form.x.setAttribute('aria-invalid', String(bad));
          form.x.setAttribute('aria-describedby', 'err');
          form.querySelector('i')!.textContent = bad ? 'Required' : '';
        };
        form.oninput = change;
        change();
      },
    }),
  );
  expect(report.cases[0]!.ui).toMatchObject({
    submitted: false,
    disabled: true,
  });
  expect(report.findings).toEqual([]);
  expect(report.ok).toBe(true);
});

it('P1: the payload contract is the schema output, whatever the baseline', async () => {
  // The form sends what was typed; the schema trims. A padded baseline must not hide it.
  const report = await fuzzForm(
    setup({
      schema: z.object({ x: z.string().trim() }),
      valid: { x: ' baseline ' },
      only: ['x/padded'],
    }),
  );
  expect(report.ok).toBe(false);
  expect(
    report.problems.join(' ') + report.findings.map((f) => f.kind).join(' '),
  ).toMatch(/payload|payload-mismatch/);
});

it('P1: a payload that corrupts a sibling field is a mismatch', async () => {
  const report = await fuzzForm(
    setup({
      html: '<input name="x"><input name="y">',
      valid: { x: 'Ann', y: 'ok' },
      schema: z.object({ x: z.string(), y: z.string() }),
      handle: (form) => ({
        x: form.x.value,
        y: form.x.value === 'Ann' ? 'ok' : 'CORRUPTED',
      }),
    }),
  );
  expect(report.findings).toEqual([
    expect.objectContaining({
      kind: 'payload-mismatch',
      message: expect.stringContaining('"y"'),
    }),
  ]);
});

it('P1: a form that marks a valid value invalid but submits it does not pass', async () => {
  const report = await fuzzForm(
    setup({
      init: (form) => {
        form.x.onblur = () => {
          const bad = form.x.value !== 'Ann';
          form.x.setAttribute('aria-invalid', String(bad));
          form.x.setAttribute('aria-describedby', 'err');
          form.querySelector('i')!.textContent = bad ? 'Invalid name' : '';
        };
      },
    }),
  );
  expect(report.findings.map((f) => f.kind)).toEqual(['ui-rejects-valid']);
});

it('P1: a live error that quotes the input is announced', async () => {
  const schema = z.object({ x: z.string().refine((s) => s === 'Ann') });
  const report = await fuzzForm(
    setup({
      html: '<input name="x"><p role="alert"></p>',
      schema,
      handle: (form) => {
        if (schema.safeParse({ x: form.x.value }).success)
          return { x: form.x.value };
        form.x.setAttribute('aria-invalid', 'true');
        form.querySelector('p')!.textContent = `Unknown name: ${form.x.value}`;
        return undefined;
      },
    }),
  );
  expect(report.cases[0]!.ui).toMatchObject({
    announced: true,
    message: `Unknown name: O'Brien "Annie"`,
  });
  expect(report.findings).toEqual([]);
});

it('P1: a password the browser rewrites is not called benign', async () => {
  const report = await fuzzForm(
    setup({
      html: '<input name="x" type="password">',
      only: ['x/newline-insert'],
    }),
  );
  const kase = report.cases[0]!;
  expect(kase.dom).not.toBe(kase.input);
  expect(kase.rewrite).toBe('changed');
  expect(report.findings.map((f) => f.kind)).toEqual(['silent-rewrite']);
});

it('P1: different errors are different causes, and shrinking keeps the same error', async () => {
  const report = await fuzzForm(
    setup({
      only: ['x/quotes', 'x/braces'],
      shrink: 32,
      handle: (form) => {
        if (form.x.value.includes("O'Brien"))
          throw new TypeError('apostrophe transform failed');
        if (form.x.value.includes('"'))
          throw new TypeError('double quote transform failed');
        if (form.x.value.includes('{'))
          throw new TypeError('bracket parser failed');
        return { x: form.x.value };
      },
    }),
  );
  expect(report.causes.map((c) => c.cause).sort()).toEqual([
    'x: the form crashes (TypeError: apostrophe transform failed)',
    'x: the form crashes (TypeError: bracket parser failed)',
  ]);
  const quotes = report.findings.find((f) => f.case === 'x/quotes')!;
  expect(quotes.minimal).toBe("O'Brien");
});

it('P2: two forms fuzzed in turn on one page do not collide', async () => {
  const forms = [0, 1].map(() => {
    const form = document.body.appendChild(
      document.createElement('form'),
    ) as Form;
    form.innerHTML = '<input name="x"><button>Save</button>';
    return form;
  });
  try {
    for (const form of forms) {
      let sent: unknown;
      form.onsubmit = (event) => {
        event.preventDefault();
        sent = { x: form.x.value };
      };
      const report = await fuzzForm({
        seed: 'review',
        schema: z.object({ x: z.string() }),
        valid: { x: 'Ann' },
        only: ['x/quotes'],
        driver: driver(),
        form,
        sent: () => sent,
      });
      expect(report.problems).toEqual([]);
      expect(report.ok).toBe(true);
    }
    expect(document.querySelectorAll('[data-form-fuzz]')).toHaveLength(0);
  } finally {
    for (const form of forms) form.remove();
  }
});

it('P2: a huge schema limit leaves out boundaries it cannot build, instead of throwing', async () => {
  const report = await fuzzForm(
    setup({
      schema: z.object({ x: z.string().max(Number.MAX_SAFE_INTEGER) }),
      only: ['x/empty'],
    }),
  );
  expect(report.ok).toBe(true);
});

it('a hidden input with the name says how to name the visible one, or to leave the field out', async () => {
  const html = '<input name="x" type="hidden" value="Ann"><input class="seen">';
  const options = {
    html,
    init: (form: Form) => {
      const seen = form.querySelector<HTMLInputElement>('.seen')!;
      seen.oninput = () => (form.x.value = seen.value);
    },
  };
  const report = await fuzzForm(setup(options));
  expect(report.fields[0]!.reason).toBe(
    "its input is type=\"hidden\", which form fuzz does not drive yet; name the input a person types into with fields: { x: '<selector>' }, or leave this field out with ignore: ['x'] if nobody types into it",
  );
  host!.remove();
  const mended = await fuzzForm(setup({ ...options, fields: { x: '.seen' } }));
  expect(mended.unreached).toEqual([]);
  expect(mended.ok, formatFormFuzz(mended)).toBe(true);
  host!.remove();
  const other = await fuzzForm(
    setup({ html: '<input name="x" type="range">' }),
  );
  expect(other.fields[0]!.reason).toBe(
    'its input is type="range", which form fuzz does not drive yet',
  );
  host!.remove();
  const token = {
    html: '<input name="x"><input name="csrf-token" type="hidden" value="abc">',
    schema: z.object({ x: z.string(), 'csrf-token': z.string() }),
    valid: { x: 'Ann', 'csrf-token': 'abc' },
  };
  const unreached = await fuzzForm(setup(token));
  expect(unreached.unreached).toEqual(['csrf-token']);
  expect(unreached.fields[1]!.reason).toContain(
    'fields: { "csrf-token": \'<selector>\' }, or leave this field out with ignore: ["csrf-token"] if',
  );
  host!.remove();
  const without = await fuzzForm(setup({ ...token, ignore: ['csrf-token'] }));
  expect(without.ok, formatFormFuzz(without)).toBe(true);
});

it('a field that formats on blur is a rewrite until `input` undoes it, as the guide says', async () => {
  const plain = (text: unknown) => String(text).replace(/,/g, '');
  const schema = z.object({ price: z.coerce.number().min(0).max(5000) });
  const options: Parameters<typeof setup>[0] = {
    html: '<input name="price">',
    schema,
    valid: { price: '12' },
    only: ['price/maximum'],
    init: (form) => {
      form.price.onblur = () =>
        (form.price.value = Number(plain(form.price.value)).toLocaleString(
          'en',
        ));
    },
    handle: (form) => ({ price: Number(plain(form.price.value)) }),
  };
  const report = await fuzzForm(setup(options));
  expect(report.cases[0]).toMatchObject({ input: '5000', dom: '5,000' });
  expect(report.causes.map((c) => [c.kind, c.example.case])).toEqual([
    ['silent-rewrite', 'price/maximum'],
    ['ui-accepts-invalid', 'price/maximum'],
  ]);
  expect(report.replay).toEqual(['price/maximum']); // two causes, one case
  host!.remove();
  const mended = await fuzzForm(
    setup({
      ...options,
      input: ({ price }) => ({ price: String(price).replace(/,/g, '') }),
    }),
  );
  expect(mended.ok, formatFormFuzz(mended)).toBe(true);
});
