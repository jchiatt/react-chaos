import { type } from 'arktype';
import { Component, useState, type FormEvent, type ReactNode } from 'react';
import * as v from 'valibot';
import { afterEach, describe, expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { z } from 'zod';
import {
  formatFormFuzz,
  fuzzForm,
  pageDriver,
  vitestDriver,
  type FormFuzzOptions,
  type FormFuzzReport,
  type StandardSchemaV1,
} from '../src/forms';
import { mountForm } from './harness';

// Every test here runs in Chromium and in Firefox, with Playwright typing.
const playwright = () => vitestDriver(commands);
let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

const values = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Record<string, string>;

/** A form that gates on `gate` and shows linked, announced errors: a well-behaved form. */
function GoodForm({
  gate,
  onSubmit,
  children,
  send = (data) => data,
}: {
  gate: StandardSchemaV1;
  onSubmit: (v: unknown) => void;
  children: (errors: Record<string, string>) => ReactNode;
  send?: (parsed: unknown, raw: Record<string, string>) => unknown;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = values(event.currentTarget);
    const result = await gate['~standard'].validate(raw);
    if (result.issues) {
      const next: Record<string, string> = {};
      for (const issue of result.issues)
        next[String(issue.path?.[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    onSubmit(send(result.value, raw));
  }
  return (
    <form noValidate onSubmit={submit}>
      {children(errors)}
      <button>Save</button>
    </form>
  );
}

/** An input with its error linked and aria-invalid, as it should be. */
function Field({
  name,
  error,
  ...props
}: {
  name: string;
  error?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <>
      <input
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        {...props}
      />
      {error && <p id={`${name}-error`}>{error}</p>}
    </>
  );
}

async function fuzz(
  render: (onSubmit: (v: unknown) => void) => ReactNode,
  options: Omit<
    FormFuzzOptions,
    'form' | 'reset' | 'sent' | 'driver' | 'seed'
  > &
    Partial<Pick<FormFuzzOptions, 'driver' | 'seed'>>,
): Promise<FormFuzzReport> {
  const h = mountForm((onSubmit) => <>{render(onSubmit)}</>);
  cleanup = h.unmount;
  return fuzzForm({
    seed: 'test',
    driver: playwright(),
    form: h.form,
    reset: h.reset,
    sent: h.sent,
    ...options,
  });
}

const causes = (report: FormFuzzReport) => report.causes.map((c) => c.cause);

describe('a well-behaved form', () => {
  const schema = z.object({
    name: z
      .string()
      .trim()
      .min(1, 'Name?')
      .max(40)
      .regex(/[^\s​-‍⁠﻿]/u, 'Name?'),
    email: z.email('Email?'),
    age: z
      .string()
      .regex(/^\d{1,3}$/, 'Age?')
      .transform(Number),
  });
  const render = (onSubmit: (v: unknown) => void) => (
    <GoodForm gate={schema} onSubmit={onSubmit}>
      {(e) => (
        <>
          <Field name="name" error={e.name} />
          <Field name="email" type="email" error={e.email} />
          <Field name="age" inputMode="numeric" error={e.age} />
        </>
      )}
    </GoodForm>
  );
  const valid = { name: 'Ann Lee', email: 'ann@example.com', age: '41' };

  it('passes every case, and says so', async () => {
    const report = await fuzz(render, { schema, valid });
    expect(report.problems).toEqual([]);
    expect(causes(report)).toEqual([]);
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.summary.cases).toBeGreaterThanOrEqual(50);
    expect(report.browser).toMatch(new RegExp(`^${server.browser}`));
    expect(report.fields.map((f) => [f.name, f.type, f.group])).toEqual([
      ['name', 'text', 'text'],
      ['email', 'email', 'email'],
      ['age', 'text', 'number'],
    ]);
  });

  it('runs the same cases in the same order for the same seed', async () => {
    const a = await fuzz(render, { schema, valid, seed: 'one', budget: 12 });
    cleanup?.();
    const b = await fuzz(render, { schema, valid, seed: 'one', budget: 12 });
    cleanup?.();
    const c = await fuzz(render, { schema, valid, seed: 'two', budget: 12 });
    const ids = (r: FormFuzzReport) => r.cases.map((x) => x.id);
    expect(ids(a)).toHaveLength(12);
    expect(ids(b)).toEqual(ids(a));
    expect(ids(c)).not.toEqual(ids(a));
    expect(a.cases.map((x) => x.dom)).toEqual(b.cases.map((x) => x.dom));
  });

  it('replays one case by id, and names the cases when an id is wrong', async () => {
    const one = await fuzz(render, { schema, valid, only: ['email/no-tld'] });
    expect(one.cases.map((c) => c.id)).toEqual(['email/no-tld']);
    expect(one.cases[0]!.ui).toMatchObject({
      submitted: false,
      ariaInvalid: true,
      announced: true,
      message: 'Email?',
    });
    cleanup?.();
    const wrong = await fuzz(render, { schema, valid, only: ['email/nope'] });
    expect(wrong.ok).toBe(false);
    expect(wrong.cases).toEqual([]);
    expect(wrong.problems[0]).toMatch(/no case "email\/nope".*email\/no-tld/);
  });
});

describe('finding kinds, end to end', () => {
  it('silent-rewrite and suspect-accept: type="number" with z.coerce.number()', async () => {
    const schema = z.object({ tip: z.coerce.number().min(0).max(100) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => <Field name="tip" type="number" error={e.tip} />}
        </GoodForm>
      ),
      {
        schema,
        valid: { tip: '2' },
        only: ['tip/locale-comma', 'tip/empty-number', 'tip/negative'],
      },
    );
    expect(causes(report).sort()).toEqual([
      'tip: the number input rewrites what it cannot read',
      'tip: the schema accepts a blank input as a number',
    ]);
    const comma = report.cases.find((c) => c.id === 'tip/locale-comma')!;
    // The research's headline: same keys, two browsers, two different numbers.
    expect(comma).toMatchObject(
      server.browser === 'chromium'
        ? { dom: '15', sent: 15 }
        : { dom: '', sent: 0 },
    );
    expect(report.cases.find((c) => c.id === 'tip/negative')!.outcome).toBe(
      'pass',
    );
  });

  it('silent-rewrite: maxlength cuts text and characters', async () => {
    const schema = z.object({ name: z.string().max(40) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => <Field name="name" maxLength={6} error={e.name} />}
        </GoodForm>
      ),
      {
        schema,
        valid: { name: 'Ann' },
        only: [
          'name/maxlength-overflow',
          'name/maxlength-zwj',
          'name/zwj-family',
          'name/quotes',
        ],
      },
    );
    const byCause = Object.fromEntries(
      report.causes.map((c) => [c.cause, [...c.cases].sort()]),
    );
    expect(byCause).toEqual({
      'name: maxlength=6 cuts text the schema allows': [
        'name/maxlength-overflow',
        'name/quotes',
      ],
      'name: maxlength=6 splits characters': [
        'name/maxlength-zwj',
        'name/zwj-family',
      ],
    });
    expect(report.cases.find((c) => c.id === 'name/zwj-family')!.dom).toBe(
      '👨‍👩‍',
    );
  });

  it('ui-accepts-invalid: a form that checks nothing', async () => {
    const schema = z.object({ email: z.email() });
    const report = await fuzz(
      (onSubmit) => (
        <form
          noValidate
          onSubmit={(e) => (
            e.preventDefault(),
            onSubmit(values(e.currentTarget))
          )}
        >
          <input name="email" type="email" />
          <button>Save</button>
        </form>
      ),
      {
        schema,
        valid: { email: 'ann@example.com' },
        only: ['email/no-tld', 'email/plus'],
      },
    );
    expect(causes(report)).toEqual([
      'email: the form submits values the schema refuses',
    ]);
    expect(report.causes[0]!.cases).toEqual(['email/no-tld']);
  });

  it('ui-rejects-valid: an HTML pattern stricter than the schema', async () => {
    const schema = z.object({ name: z.string().min(1) });
    const report = await fuzz(
      (onSubmit) => (
        // No noValidate: the browser's own validation blocks the submit.
        <form
          onSubmit={(e) => (
            e.preventDefault(),
            onSubmit(values(e.currentTarget))
          )}
        >
          {/* The button sits under the field, where Firefox shows its bubble. */}
          <div>
            <input name="name" pattern="[A-Za-z ]+" />
          </div>
          <button>Save</button>
        </form>
      ),
      {
        schema,
        valid: { name: 'Ann' },
        only: ['name/rtl', 'name/cjk', 'name/padded'],
        seed: 'b', // runs name/padded last
      },
    );
    expect(causes(report)).toEqual([
      'name: the form refuses values the schema accepts',
    ]);
    const [first, second, last] = report.cases;
    expect([first!.ui.nativeInvalid, second!.ui.nativeInvalid]).toEqual([
      true,
      true,
    ]);
    // Firefox leaves its validation bubble over the next form unless the
    // field turns valid first; the bubble would swallow this submit.
    expect(last).toMatchObject({ id: 'name/padded', outcome: 'pass' });
  });

  it('unannounced-error: error text with no link and no aria-invalid', async () => {
    const schema = z.object({ email: z.email() });
    function Form({ onSubmit }: { onSubmit: (v: unknown) => void }) {
      const [error, setError] = useState('');
      return (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const r = schema.safeParse(values(e.currentTarget));
            if (r.success) onSubmit(r.data);
            else setError('Check your email.');
          }}
        >
          <input name="email" type="email" />
          {error && <p className="error">{error}</p>}
          <button>Save</button>
        </form>
      );
    }
    const report = await fuzz((onSubmit) => <Form onSubmit={onSubmit} />, {
      schema,
      valid: { email: 'ann@example.com' },
      only: ['email/no-at'],
    });
    expect(report.findings).toEqual([
      expect.objectContaining({
        kind: 'unannounced-error',
        cause: 'email: its error is not announced',
      }),
    ]);
    expect(report.cases[0]!.ui.message).toBe('Check your email.');
  });

  it('payload-mismatch: the schema trims, the form sends what was typed', async () => {
    const schema = z.object({ name: z.string().trim().min(1) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit} send={(_, raw) => raw}>
          {(e) => <Field name="name" error={e.name} />}
        </GoodForm>
      ),
      { schema, valid: { name: 'Ann' }, only: ['name/padded'] },
    );
    expect(report.findings).toEqual([
      expect.objectContaining({
        kind: 'payload-mismatch',
        message:
          'the form submitted "  Ann Lee  " for "name", but the contract says "Ann Lee"',
      }),
    ]);
  });

  it('crash: an error boundary replaces the form', async () => {
    const schema = z.object({ name: z.string() });
    class Boundary extends Component<
      { children: ReactNode },
      { failed: boolean }
    > {
      override state = { failed: false };
      static getDerivedStateFromError() {
        return { failed: true };
      }
      override render() {
        return this.state.failed ? (
          <p>Something went wrong.</p>
        ) : (
          this.props.children
        );
      }
    }
    function Fragile({ onSubmit }: { onSubmit: (v: unknown) => void }) {
      const [name, setName] = useState('');
      if (name.includes('<')) throw new Error('unescaped markup');
      return (
        <form
          noValidate
          onSubmit={(e) => (e.preventDefault(), onSubmit({ name }))}
        >
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <button>Save</button>
        </form>
      );
    }
    const originalError = console.error;
    console.error = () => {}; // React logs the error the boundary caught
    try {
      const report = await fuzz(
        (onSubmit) => (
          <Boundary>
            <Fragile onSubmit={onSubmit} />
          </Boundary>
        ),
        { schema, valid: { name: 'Ann' }, only: ['name/markup', 'name/cjk'] },
      );
      expect(report.findings).toEqual([
        expect.objectContaining({ kind: 'crash', case: 'name/markup' }),
      ]);
      expect(report.cases.find((c) => c.id === 'name/cjk')!.outcome).toBe(
        'pass',
      );
    } finally {
      console.error = originalError;
    }
  });
});

describe('problems are never a pass', () => {
  const schema = z.object({ email: z.email() });
  const render = (onSubmit: (v: unknown) => void) => (
    <GoodForm gate={schema} onSubmit={onSubmit}>
      {(e) => <Field name="email" type="email" error={e.email} />}
    </GoodForm>
  );

  it('reports a baseline the schema rejects, and runs no cases', async () => {
    const report = await fuzz(render, {
      schema,
      valid: { email: 'not an email' },
    });
    expect(report.ok).toBe(false);
    expect(report.cases).toEqual([]);
    expect(report.problems[0]).toMatch(
      /schema rejects the baseline `valid`: email:/,
    );
  });

  it('reports a form that will not submit its baseline', async () => {
    const report = await fuzz(
      () => (
        <form noValidate onSubmit={(e) => e.preventDefault()}>
          <input name="email" type="email" />
          <button>Save</button>
        </form>
      ),
      { schema, valid: { email: 'ann@example.com' } },
    );
    expect(report.ok).toBe(false);
    expect(report.problems[0]).toMatch(/did not submit the baseline/);
  });

  it('reports a baseline value the browser changes', async () => {
    const report = await fuzz(render, {
      schema,
      valid: { email: '  ann@example.com' },
    });
    expect(report.problems[0]).toMatch(
      /valid.email is "  ann@example.com", but the email input holds "ann@example.com"/,
    );
  });

  it('reports schema fields with no input as unreached, unless ignored', async () => {
    const wide = z.object({
      email: z.email(),
      plan: z.enum(['clay', 'glaze']).optional(),
      referral: z.string().optional(),
    });
    const render = (onSubmit: (v: unknown) => void) => (
      <GoodForm gate={wide} onSubmit={onSubmit}>
        {(e) => (
          <>
            <Field name="email" type="email" error={e.email} />
          </>
        )}
      </GoodForm>
    );
    const report = await fuzz(render, {
      schema: wide,
      valid: { email: 'ann@example.com' },
      budget: 3,
    });
    expect(report.unreached).toEqual(['plan', 'referral']);
    expect(report.fields.find((f) => f.name === 'plan')!.reason).toBe(
      'the form has no input named "plan"',
    );
    expect(report.ok).toBe(false);
    expect(formatFormFuzz(report)).toContain(
      '? referral unreached: the form has no input named "referral". That proves nothing.',
    );
    cleanup?.();
    const ignored = await fuzz(render, {
      schema: wide,
      valid: { email: 'ann@example.com' },
      ignore: ['plan', 'referral'],
      only: ['email/plus'],
    });
    expect(ignored.unreached).toEqual([]);
    expect(ignored.ok).toBe(true);
  });
});

describe('dropdowns, checkboxes and radio buttons', () => {
  const schema = z.object({
    name: z.string().regex(/[a-z]/i, 'Name?'),
    plan: z.enum(['free', 'team'], 'Plan?'),
    size: z.enum(['s', 'l'], 'Size?'),
    terms: z.literal('on', 'Terms?'),
  });
  const valid = { name: 'Ann', plan: 'team', size: 'l', terms: 'on' };
  const mark = (name: string, error?: string) =>
    error
      ? { 'aria-invalid': true as const, 'aria-describedby': `${name}-error` }
      : {};
  const Error = ({ name, error }: { name: string; error?: string }) =>
    error ? <p id={`${name}-error`}>{error}</p> : null;
  const plans = (
    <>
      <option value="">Choose a plan</option>
      <option value="free">Free</option>
      <option value="team">Team</option>
    </>
  );
  const fields = (e: Record<string, string>) => (
    <>
      <Field name="name" error={e.name} />
      <select name="plan" {...mark('plan', e.plan)}>
        {plans}
      </select>
      <Error name="plan" error={e.plan} />
      <fieldset aria-describedby={e.size && 'size-error'}>
        <input type="radio" name="size" value="s" />
        <input type="radio" name="size" value="l" />
      </fieldset>
      <Error name="size" error={e.size} />
      <input type="checkbox" name="terms" {...mark('terms', e.terms)} />
      <Error name="terms" error={e.terms} />
    </>
  );

  it('sets them from `valid`, and tests the form with nothing chosen', async () => {
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {fields}
        </GoodForm>
      ),
      { schema, valid },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.summary.cases).toBeGreaterThan(15);
    expect(
      report.cases.filter((c) => c.unset).map((c) => [c.id, c.ui.submitted]),
    ).toEqual(
      expect.arrayContaining([
        ['plan/empty', false],
        ['size/empty', false],
        ['terms/empty', false],
      ]),
    );
    expect(report.fields.map((f) => [f.name, f.reached, f.choice])).toEqual([
      ['name', true, undefined],
      ['plan', false, 'select'],
      ['size', false, 'radio'],
      ['terms', false, 'checkbox'],
    ]);
    expect(report.notes).toEqual([
      'plan, size, terms: set from `valid`. The one thing tested of them is the form with nothing chosen there.',
    ]);
  });

  it('says so when it tested nothing of them', async () => {
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {fields}
        </GoodForm>
      ),
      { schema, valid, only: ['name/rtl'] },
    );
    expect(report.notes).toEqual([
      'plan, size, terms: set from `valid`, and not tested.',
    ]);
  });

  it('finds a form that sends the empty choice its schema refuses', async () => {
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm
          gate={z.object({})}
          onSubmit={onSubmit}
          send={(_, raw) => raw}
        >
          {() => fields({})}
        </GoodForm>
      ),
      { schema, valid, only: ['plan/empty', 'size/empty', 'terms/empty'] },
    );
    expect(causes(report).sort()).toEqual([
      'plan: the form submits values the schema refuses',
      'size: the form submits values the schema refuses',
      'terms: the form submits values the schema refuses',
    ]);
    expect(formatFormFuzz(report)).toContain(
      'terms/empty  left unticked  schema ✗  form sent undefined\n' +
        '      the schema refuses "terms" left unticked ("Terms?"), but the form submitted it',
    );
  });

  /** A form that keeps its state in React, as most do with a library. */
  function StateForm({
    schema,
    onSubmit,
    button,
    children,
  }: {
    schema: z.ZodType;
    onSubmit: (v: unknown) => void;
    button?: (state: Record<string, unknown>) => boolean | 'aria' | undefined;
    children: (
      state: Record<string, any>,
      set: (next: Record<string, unknown>) => void,
      errors: Record<string, string>,
    ) => ReactNode;
  }) {
    const [state, setState] = useState<Record<string, unknown>>({ name: '' });
    const [errors, setErrors] = useState<Record<string, string>>({});
    return (
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const result = schema.safeParse(state);
          setErrors(
            Object.fromEntries(
              (result.error?.issues ?? []).map((i) => [i.path[0], i.message]),
            ),
          );
          if (result.success) onSubmit(result.data);
        }}
      >
        <input
          name="name"
          value={String(state.name)}
          onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))}
          {...mark('name', errors.name)}
        />
        <Error name="name" error={errors.name} />
        {children(
          state,
          (next) => setState((s) => ({ ...s, ...next })),
          errors,
        )}
        <button
          disabled={button?.(state) === true}
          aria-disabled={button?.(state) === 'aria' || undefined}
        >
          Save
        </button>
      </form>
    );
  }
  const name = schema.shape.name;

  it('takes true for a checkbox, and a button that waits for it is no finding', async () => {
    const schema = z.object({ name, terms: z.literal(true) });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm
          schema={schema}
          onSubmit={onSubmit}
          button={(state) => !state.terms}
        >
          {(state, set) => (
            <input
              type="checkbox"
              name="terms"
              checked={!!state.terms}
              onChange={(e) => set({ terms: e.target.checked })}
            />
          )}
        </StateForm>
      ),
      { schema, valid: { name: 'Ann', terms: true }, budget: 6 },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
  });

  it('clicks the button a library draws, not the box it hides', async () => {
    const schema = z.object({
      name,
      plan: z.enum(['free', 'team'], 'Plan?'),
      terms: z.literal(true, 'Terms?'),
    });
    const widgets = (named: boolean) => (onSubmit: (v: unknown) => void) => (
      <StateForm schema={schema} onSubmit={onSubmit}>
        {(state, set, e) => (
          <>
            <button type="button" role="combobox" {...mark('plan', e.plan)}>
              {state.plan ?? 'Choose'}
            </button>
            <select
              aria-hidden
              tabIndex={-1}
              name={named ? 'plan' : undefined}
              value={state.plan ?? ''}
              onChange={(event) => set({ plan: event.target.value })}
            >
              {plans}
            </select>
            <Error name="plan" error={e.plan} />
            <button
              type="button"
              role="checkbox"
              aria-checked={!!state.terms}
              onClick={() => set({ terms: !state.terms })}
              {...mark('terms', e.terms)}
            />
            <input
              type="checkbox"
              aria-hidden
              tabIndex={-1}
              name={named ? 'terms' : undefined}
              checked={!!state.terms}
              readOnly
            />
            <Error name="terms" error={e.terms} />
          </>
        )}
      </StateForm>
    );
    const options = {
      schema,
      valid: { name: 'Ann', plan: 'team', terms: true },
      only: ['name/spaces', 'plan/empty', 'terms/empty'],
    };
    const report = await fuzz(widgets(true), options);
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    cleanup?.();

    // Without names, the message has the line to add, and the line works.
    const lost = await fuzz(widgets(false), options);
    expect(lost.cases).toEqual([]);
    expect(lost.problems.join('\n')).toContain(
      'There is no case "plan/empty".',
    );
    cleanup?.();
    const plain = await fuzz(widgets(false), { ...options, only: undefined });
    expect(plain.problems[1]).toBe(
      `Nothing set plan, terms, which may be why. To have them set from \`valid\`, add fields: { plan: 'select', terms: '[role="checkbox"]' }.`,
    );
    cleanup?.();
    const pointed = await fuzz(widgets(false), {
      ...options,
      fields: { plan: 'select', terms: '[role="checkbox"]' },
    });
    expect(pointed.ok, formatFormFuzz(pointed)).toBe(true);
    cleanup?.();
    const button = await fuzz(widgets(false), {
      ...options,
      fields: { plan: '[role="combobox"]', terms: '[role="checkbox"]' },
    });
    expect(button.ok, formatFormFuzz(button)).toBe(true);
  });

  it.each([
    ['Plan?', 'Choose a plan'],
    ['Pick one.', 'Choose a plan'],
    ['Pick one.', 'Plan?'],
  ])(
    'quotes the error that came, %s, not the placeholder that came back, %s',
    async (error, placeholder) => {
      const schema = z.object({
        name,
        plan: z.enum(['free', 'team'], 'Plan?'),
      });
      // As when shadcn's `<FormControl>` stands around `<Select>` and not around
      // `<SelectTrigger>`: nothing links the error to the button.
      const report = await fuzz(
        (onSubmit) => (
          <StateForm schema={schema} onSubmit={onSubmit}>
            {(state, set, e) => (
              <>
                <button type="button" role="combobox">
                  {state.plan || placeholder}
                </button>
                <select
                  aria-hidden
                  tabIndex={-1}
                  name="plan"
                  value={state.plan ?? ''}
                  onChange={(event) => set({ plan: event.target.value })}
                >
                  <option value="" />
                  <option value="free">Free</option>
                  <option value="team">Team</option>
                </select>
                {e.plan && <p>{error}</p>}
              </>
            )}
          </StateForm>
        ),
        {
          schema,
          valid: { name: 'Ann', plan: 'team' },
          only: ['plan/empty'],
        },
      );
      expect(causes(report)).toEqual(['plan: its error is not announced']);
      expect(report.cases[0]!.ui).toMatchObject({
        message: error,
        announced: false,
      });
      expect(report.findings[0]!.message).toContain(
        `a link from the field to "${error}"`,
      );
    },
  );

  it.each([
    ['the words of the schema', 'Plan?'],
    ['words of its own', 'Choose a plan.'],
  ])(
    'quotes an error that stood there before the submit, in %s, and not the summary that came',
    async (_, error) => {
      const schema = z.object({
        name,
        plan: z.enum(['free', 'team'], 'Plan?'),
      });
      const report = await fuzz(
        (onSubmit) => (
          <StateForm schema={schema} onSubmit={onSubmit}>
            {(state, set, e) => (
              <>
                <select
                  name="plan"
                  value={state.plan ?? 'free'}
                  onChange={(event) => set({ plan: event.target.value })}
                >
                  {plans}
                </select>
                {state.plan === '' && <p>{error}</p>}
                {e.plan && <p>Please fix the errors below.</p>}
              </>
            )}
          </StateForm>
        ),
        {
          schema,
          valid: { name: 'Ann', plan: 'team' },
          only: ['plan/empty'],
        },
      );
      expect(causes(report)).toEqual(['plan: its error is not announced']);
      expect(report.cases[0]!.ui.message).toBe(error);
    },
  );

  it.each(['Plan?', 'Pick one.', 'Empty: Choose a plan'])(
    'quotes an error that takes the place of the placeholder, %s, and not the summary below',
    async (error) => {
      const schema = z.object({
        name,
        plan: z.enum(['free', 'team'], 'Plan?'),
      });
      const report = await fuzz(
        (onSubmit) => (
          <StateForm schema={schema} onSubmit={onSubmit}>
            {(state, set, e) => (
              <>
                <button type="button" role="combobox">
                  {state.plan || (e.plan ? error : 'Choose a plan')}
                </button>
                <select
                  aria-hidden
                  tabIndex={-1}
                  name="plan"
                  value={state.plan ?? ''}
                  onChange={(event) => set({ plan: event.target.value })}
                >
                  <option value="" />
                  <option value="team">Team</option>
                </select>
                {e.plan && <p>Please check your answers.</p>}
              </>
            )}
          </StateForm>
        ),
        {
          schema,
          valid: { name: 'Ann', plan: 'team' },
          only: ['plan/empty'],
        },
      );
      expect(causes(report)).toEqual(['plan: its error is not announced']);
      expect(report.cases[0]!.ui.message).toBe(error);
    },
  );

  describe('several values under one name', () => {
    const schema = z.object({
      name,
      days: z.array(z.enum(['mon', 'tue', 'wed'])).min(1, 'Days?'),
    });
    const days = ['mon', 'tue', 'wed'];
    const controls: [string, string, (error?: string) => ReactNode][] = [
      [
        'a multiple select',
        'left without a choice',
        (error) => (
          <select name="days" multiple {...mark('days', error)}>
            {days.map((day) => (
              <option key={day}>{day}</option>
            ))}
          </select>
        ),
      ],
      [
        'checkboxes',
        'left unticked',
        (error) => (
          <fieldset>
            {days.map((day) => (
              <input
                key={day}
                type="checkbox"
                name="days"
                value={day}
                {...mark('days', error)}
              />
            ))}
          </fieldset>
        ),
      ],
    ];

    /** Checks what it reads, or nothing at all, and sends what `days` makes of it. */
    function DaysForm({
      control,
      onSubmit,
      checks = true,
      send = (sent) => sent,
    }: {
      control: (error?: string) => ReactNode;
      onSubmit: (v: unknown) => void;
      checks?: boolean;
      send?: (days: unknown[]) => unknown;
    }) {
      const [errors, setErrors] = useState<Record<string, string>>({});
      return (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const read = { name: data.get('name'), days: data.getAll('days') };
            const issues = checks ? schema.safeParse(read).error?.issues : [];
            setErrors(
              Object.fromEntries(
                (issues ?? []).map((i) => [String(i.path[0]), i.message]),
              ),
            );
            if (!issues?.length) onSubmit({ ...read, days: send(read.days) });
          }}
        >
          <Field name="name" error={errors.name} />
          {control(errors.days)}
          <Error name="days" error={errors.days} />
          <button>Save</button>
        </form>
      );
    }
    const valid = { name: 'Ann', days: ['mon', 'wed'] };

    it.each(controls)(
      '%s: set from a list, and left empty',
      async (_, unset, control) => {
        const report = await fuzz(
          (onSubmit) => <DaysForm control={control} onSubmit={onSubmit} />,
          { schema, valid, only: ['name/markup', 'days/empty'] },
        );
        expect(report.ok, formatFormFuzz(report)).toBe(true);
        const sent = report.cases.find((c) => c.id === 'name/markup')!;
        expect(sent.ui.submitted).toBe(true);
        const empty = report.cases.find((c) => c.id === 'days/empty')!;
        expect(empty).toMatchObject({
          unset,
          ui: { submitted: false, message: 'Days?', announced: true },
        });
        cleanup?.();

        const open = await fuzz(
          (onSubmit) => (
            <DaysForm control={control} onSubmit={onSubmit} checks={false} />
          ),
          { schema, valid, only: ['days/empty'] },
        );
        expect(causes(open)).toEqual([
          'days: the form submits values the schema refuses',
        ]);
        expect(open.cases[0]!.sent).toEqual([]);
      },
    );

    it.each(controls)(
      '%s: a form that sends only the first is never OK',
      async (_, _unset, control) => {
        for (const [send, sent] of [
          [(all: unknown[]) => all.slice(0, 1), '["mon"]'],
          [(all: unknown[]) => all[0], '"mon"'],
        ] as const) {
          const report = await fuzz(
            (onSubmit) => (
              <DaysForm control={control} onSubmit={onSubmit} send={send} />
            ),
            { schema, valid },
          );
          cleanup?.();
          expect(report.ok).toBe(false);
          expect(report.cases).toEqual([]);
          expect(report.problems).toHaveLength(1);
          expect(report.problems[0]).toContain(
            `At the baseline, the form submitted ${sent} for "days", but the contract says ["mon","wed"]`,
          );
        }
      },
    );
  });

  it('ticks a box once that a library draws and keeps for itself', async () => {
    function Box() {
      const [on, setOn] = useState(false);
      return (
        <>
          <button
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => setOn(!on)}
          />
          <input
            type="checkbox"
            name="terms"
            aria-hidden
            tabIndex={-1}
            checked={on}
            readOnly
          />
        </>
      );
    }
    const schema = z.object({ name, terms: z.literal('on') });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <Box />
            </>
          )}
        </GoodForm>
      ),
      { schema, valid: { name: 'Ann', terms: 'on' }, only: ['name/rtl'] },
    );
    expect(report.summary.passed, formatFormFuzz(report)).toBe(1);
  });

  it('asks the schema about what a hidden input sends for an unticked box', async () => {
    const schema = z.object({ name, news: z.enum(['yes', 'no']) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <input type="hidden" name="news" value="no" />
              <input type="checkbox" name="news" value="yes" />
            </>
          )}
        </GoodForm>
      ),
      {
        schema,
        valid: { name: 'Ann', news: 'yes' },
        only: ['news/empty', 'name/rtl'],
        // Written for a form that always has a value.
        input: (values) => ({
          ...values,
          news: (values.news as string).trim(),
        }),
      },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.cases.find((c) => c.id === 'news/empty')!.sent).toBe('no');
  });

  it('takes what a hidden input sends as the word for an unticked box', async () => {
    const schema = z.object({ name, news: z.enum(['yes', 'no']) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <input type="hidden" name="news" value="no" />
              <input type="checkbox" name="news" value="yes" />
            </>
          )}
        </GoodForm>
      ),
      { schema, valid: { name: 'Ann', news: 'no' }, budget: 2 },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
  });

  it('knows 0 as an unticked box that sends 1', async () => {
    const schema = z.object({
      name,
      news: z.union([z.literal(0), z.literal(1)]),
    });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm
          schema={z.looseObject({ name })}
          onSubmit={(v) => onSubmit({ news: 0, ...(v as object) })}
        >
          {(state, set) => (
            <input
              type="checkbox"
              name="news"
              value="1"
              checked={state.news === 1}
              onChange={(e) => set({ news: e.target.checked ? 1 : 0 })}
            />
          )}
        </StateForm>
      ),
      { schema, valid: { name: 'Ann', news: 1 }, only: ['news/empty'] },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
  });

  it('does not guess what a form means that leaves an unticked box out', async () => {
    const schema = z.object({
      name,
      news: z.literal(1, 'News?').or(z.literal(0)),
    });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm schema={schema} onSubmit={onSubmit}>
          {(state, set, e) => (
            <>
              <input
                type="checkbox"
                name="news"
                value="1"
                checked={state.news === 1}
                onChange={(ev) =>
                  set({ news: ev.target.checked ? 1 : undefined })
                }
                {...mark('news', e.news)}
              />
              <Error name="news" error={e.news} />
            </>
          )}
        </StateForm>
      ),
      { schema, valid: { name: 'Ann', news: 1 }, only: ['news/empty'] },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
  });

  it('empties a dropdown that shows up later with a choice in it', async () => {
    const schema = z.object({
      name,
      state: z.string().min(1, 'State?'),
      country: z.enum(['us', 'ca']),
    });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm schema={schema} onSubmit={onSubmit}>
          {(s, set, e) => (
            <>
              <select
                name="country"
                value={s.country ?? ''}
                onChange={(ev) =>
                  set({ country: ev.target.value, state: 'ON' })
                }
              >
                <option value="" />
                <option>ca</option>
              </select>
              {s.country && (
                <select
                  name="state"
                  value={s.state}
                  onChange={(ev) => set({ state: ev.target.value })}
                  {...mark('state', e.state)}
                >
                  <option value="" />
                  <option>ON</option>
                </select>
              )}
              <Error name="state" error={e.state} />
            </>
          )}
        </StateForm>
      ),
      {
        schema,
        valid: { name: 'Ann', state: 'ON', country: 'ca' },
        only: ['state/empty'],
      },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.summary.cases).toBe(1);
  });

  it('gives the line to add also when the form sends the field empty', async () => {
    const schema = z.object({ name, plan: z.enum(['free', 'team']) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm
          gate={z.object({ name })}
          onSubmit={(v) => onSubmit({ ...(v as object), plan: '' })}
        >
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <select>{plans}</select>
            </>
          )}
        </GoodForm>
      ),
      { schema, valid: { name: 'Ann', plan: 'team' } },
    );
    expect(report.problems.slice(1)).toEqual([
      "Nothing set plan, which may be why. To have it set from `valid`, add fields: { plan: 'select' }.",
    ]);
  });

  it('clicks a button that only says it is disabled, and sees what it does', async () => {
    const schema = z.object({ name, terms: z.literal(true) });
    const render = (holds: boolean) => (onSubmit: (v: unknown) => void) => (
      <StateForm
        schema={holds ? schema : z.looseObject({ name })}
        onSubmit={onSubmit}
        button={(state) => (state.terms ? undefined : 'aria')}
      >
        {(state, set) => (
          <input
            type="checkbox"
            name="terms"
            checked={!!state.terms}
            onChange={(e) => set({ terms: e.target.checked })}
          />
        )}
      </StateForm>
    );
    const options = {
      schema,
      valid: { name: 'Ann', terms: true },
      only: ['terms/empty'],
    };
    const report = await fuzz(render(true), options);
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    cleanup?.();
    const sends = await fuzz(render(false), options);
    expect(causes(sends)).toEqual([
      'terms: the form submits values the schema refuses',
    ]);
  });

  it('tests nothing of a box that nobody can untick, and says so', async () => {
    const schema = z.object({ name, terms: z.literal(true) });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm
          gate={z.object({ name })}
          onSubmit={(v) => onSubmit({ ...(v as object), terms: true })}
        >
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <input type="checkbox" name="terms" defaultChecked disabled />
            </>
          )}
        </GoodForm>
      ),
      { schema, valid: { name: 'Ann', terms: true }, budget: 2 },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.notes).toEqual(['terms: set from `valid`, and not tested.']);
  });

  it('makes no choice in your own app, and takes one that `reset` made', async () => {
    const saved: string[] = [];
    const save = (event: { target: { name: string } }) =>
      saved.push(event.target.name);
    const render = (chosen: boolean) => (onSubmit: (v: unknown) => void) => (
      <GoodForm gate={schema} onSubmit={onSubmit}>
        {(e) => (
          <>
            <Field name="name" error={e.name} />
            <select
              name="plan"
              defaultValue={chosen ? 'team' : ''}
              onChange={save}
            >
              {plans}
            </select>
            <input
              type="radio"
              name="size"
              value="l"
              defaultChecked={chosen}
              onChange={save}
            />
            <input
              type="checkbox"
              name="terms"
              defaultChecked={chosen}
              onChange={save}
            />
          </>
        )}
      </GoodForm>
    );
    const options = { schema, valid, driver: pageDriver() };
    const report = await fuzz(render(false), options);
    expect(report.unreached).toEqual(['plan', 'size', 'terms']);
    expect(report.fields[1]!.reason).toBe(
      'pageDriver runs in your own app, which may save what is chosen, so form fuzz chooses nothing there; choose it in `reset`, as `valid` has it',
    );
    cleanup?.();
    const chosen = await fuzz(render(true), options);
    expect(chosen.ok, formatFormFuzz(chosen)).toBe(true);
    expect(chosen.notes).toEqual([
      'plan, size, terms: set from `valid`, and not tested.',
    ]);
    expect(saved).toEqual([]);
  });

  it('names the way out for a dropdown it cannot set, and for an ignored one', async () => {
    const schema = z.object({
      name,
      plan: z.enum(['free', 'team'], 'Plan?'),
      size: z.enum(['s', 'l'], 'Size?'),
    });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm schema={schema} onSubmit={onSubmit}>
          {(state, set) => (
            <>
              <button type="button" aria-haspopup="listbox">
                {state.plan ?? 'Choose'}
              </button>
              <select
                name="size"
                value={state.size ?? ''}
                onChange={(e) => set({ size: e.target.value })}
              >
                <option value="" />
                <option>l</option>
              </select>
            </>
          )}
        </StateForm>
      ),
      {
        schema,
        valid: { name: 'Ann', plan: 'team', size: 'l' },
        ignore: ['size'],
      },
    );
    expect(report.problems.slice(1)).toEqual([
      'Nothing set size, which may be why. To have it set from `valid`, take size out of `ignore`.',
      "Nothing set plan, which may be why. Choose it in `reset`, as a person does, and add ignore: ['plan']. How: https://reactchaos.dev/docs/form-fuzz#a-dropdown-from-a-library",
    ]);
  });

  it('is never OK with a value the control does not have', async () => {
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={z.object({ name })} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <select name="plan">{plans}</select>
            </>
          )}
        </GoodForm>
      ),
      {
        schema: z.object({ name, plan: z.string().optional() }),
        valid: { name: 'Ann', plan: 'teams' },
        budget: 2,
      },
    );
    expect(report.ok).toBe(false);
    expect(report.unreached).toEqual(['plan']);
    expect(report.fields[1]!.reason).toBe(
      'its <select> has no option a person can choose with the value "teams" (values: "free", "team")',
    );
  });

  it('sets a dropdown that fills another, in any order, and a box that shows a field', async () => {
    const schema = z.object({
      name,
      note: z.string().regex(/[a-z]/i, 'Note?'),
      state: z.string().min(1, 'State?'),
      country: z.enum(['us', 'ca'], 'Country?'),
      more: z.literal(true),
    });
    const report = await fuzz(
      (onSubmit) => (
        <StateForm schema={schema} onSubmit={onSubmit}>
          {(s, set, e) => (
            <>
              <select
                name="country"
                value={s.country ?? ''}
                onChange={(ev) => set({ country: ev.target.value, state: '' })}
                {...mark('country', e.country)}
              >
                <option value="" />
                <option>us</option>
                <option>ca</option>
              </select>
              <Error name="country" error={e.country} />
              {s.country && (
                <select
                  name="state"
                  value={s.state ?? ''}
                  onChange={(ev) => set({ state: ev.target.value })}
                  {...mark('state', e.state)}
                >
                  <option value="" />
                  {s.country === 'us' && <option>TX</option>}
                </select>
              )}
              <Error name="state" error={e.state} />
              <input
                type="checkbox"
                name="more"
                checked={!!s.more}
                onChange={(ev) => set({ more: ev.target.checked })}
              />
              {s.more && (
                <input
                  name="note"
                  value={s.note ?? ''}
                  onChange={(ev) => set({ note: ev.target.value })}
                  {...mark('note', e.note)}
                />
              )}
              <Error name="note" error={e.note} />
            </>
          )}
        </StateForm>
      ),
      {
        schema,
        valid: {
          name: 'Ann',
          note: 'Hi',
          country: 'us',
          state: 'TX',
          more: true,
        },
      },
    );
    expect(report.ok, formatFormFuzz(report)).toBe(true);
    expect(report.cases.some((c) => c.id === 'note/spaces')).toBe(true);
    expect(report.notes).toContain(
      'more/empty was left out: with "more" left unticked, the form has no input for "note".',
    );
  });

  describe('a text input nobody can type into', () => {
    const unseen = { opacity: 0, pointerEvents: 'none' } as const;
    const schema = z.object({ name, plan: z.enum(['free', 'team'], 'Plan?') });
    const valid = { name: 'Ann', plan: 'team' };
    const dropdown = (takes: boolean) => (onSubmit: (v: unknown) => void) => (
      <StateForm schema={schema} onSubmit={onSubmit}>
        {(state, set, e) => (
          <>
            <div role="combobox" tabIndex={0}>
              {state.plan}
            </div>
            <input
              name="plan"
              aria-hidden
              tabIndex={-1}
              style={unseen}
              {...(takes ? { value: state.plan ?? '' } : {})}
              onChange={(event) => {
                const next = event.target.value;
                if (takes && ['free', 'team'].includes(next))
                  set({ plan: next });
              }}
              {...mark('plan', e.plan)}
            />
            <Error name="plan" error={e.plan} />
          </>
        )}
      </StateForm>
    );

    const fields = { plan: '[role="combobox"]' };

    it('is typed into by its name, as before, and the report says what to do', async () => {
      const report = await fuzz(dropdown(true), { schema, valid, budget: 3 });
      expect(report.problems).toEqual([]);
      expect(report.fields[1]).toMatchObject({ type: 'text', reached: true });
      expect(report.notes).toEqual([
        `plan: nobody can type into its input, which is out of sight. To have the dropdown beside it set instead, add fields: { plan: '[role="combobox"]' }.`,
      ]);
    });

    it('is told from another by its name, as an id may change with each mount', async () => {
      const schema = z.object({ name, plan: z.string(), size: z.string() });
      const two = (onSubmit: (v: unknown) => void) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              {['plan', 'size'].map((key) => (
                <div key={key}>
                  <div role="combobox" id={`r${Math.random()}`} tabIndex={0} />
                  <input name={key} aria-hidden tabIndex={-1} style={unseen} />
                </div>
              ))}
            </>
          )}
        </GoodForm>
      );
      const valid = { name: 'Ann', plan: 'a', size: 'b' };
      const report = await fuzz(two, { schema, valid, budget: 1 });
      expect(report.fields[2]!.unseen).toContain(
        `add fields: { size: ':has(+ [name="size"])' }.`,
      );
      cleanup?.();
      const pointed = await fuzz(two, {
        schema,
        valid,
        fields: {
          plan: ':has(+ [name="plan"])',
          size: ':has(+ [name="size"])',
        },
      });
      expect(pointed.ok, formatFormFuzz(pointed)).toBe(true);
    });

    it('has its note by the findings it explains', async () => {
      const schema = z.object({ name, website: z.string().max(3) });
      const report = await fuzz(
        (onSubmit) => (
          <GoodForm gate={z.looseObject({ name })} onSubmit={onSubmit}>
            {(e) => (
              <>
                <Field name="name" error={e.name} />
                <input
                  name="website"
                  aria-hidden
                  tabIndex={-1}
                  style={unseen}
                />
              </>
            )}
          </GoodForm>
        ),
        {
          schema,
          valid: { name: 'Ann', website: '' },
          only: ['website/markup'],
        },
      );
      const printed = formatFormFuzz(report);
      expect(printed).toContain(
        "✗ website: the form submits values the schema refuses (ui-accepts-invalid, 1 case)\n    Do this first. website: nobody can type into its input, which is out of sight. If it has to stay empty, add ignore: ['website'].\n",
      );
      expect(printed).not.toContain('· website');
    });

    it('is the dropdown whose button `fields` points to', async () => {
      const report = await fuzz(dropdown(true), { schema, valid, fields });
      expect(report.ok, formatFormFuzz(report)).toBe(true);
      expect(
        report.cases.filter((c) => c.field === 'plan').map((c) => c.id),
      ).toEqual(['plan/empty']);
      cleanup?.();
      const inApp = await fuzz(dropdown(true), {
        schema,
        valid,
        fields,
        driver: pageDriver(),
      });
      expect(inApp.unreached).toEqual(['plan']);
    });

    it('is unreached when the form does not send what was put there', async () => {
      const report = await fuzz(dropdown(false), { schema, valid, fields });
      expect(report.ok).toBe(false);
      expect(report.unreached).toEqual(['plan']);
      expect(report.fields[1]!.choice).toBeUndefined();
      expect(report.problems[1]).toContain("add ignore: ['plan']");
      cleanup?.();
      // The same where the schema does not miss it.
      const loose = z.object({ name, plan: z.string().optional() });
      const sent = await fuzz(
        (onSubmit) => (
          <StateForm schema={loose.omit({ plan: true })} onSubmit={onSubmit}>
            {() => (
              <>
                <div role="combobox" tabIndex={0} />
                <input name="plan" aria-hidden tabIndex={-1} style={unseen} />
              </>
            )}
          </StateForm>
        ),
        { schema: loose, valid, fields, budget: 2 },
      );
      expect(sent.ok).toBe(false);
      expect(sent.unreached).toEqual(['plan']);
    });

    it.each([
      ['off the page', { position: 'absolute', left: -9999 }],
      ['clear', { opacity: 0 }],
      ['one pixel', { width: 1, height: 1, overflow: 'hidden' }],
    ] as const)('may be a trap for robots: %s', async (_, style) => {
      const schema = z.object({ name, website: z.literal('') });
      const held = new Set<string>();
      const trapped = (ignore?: string[]) =>
        fuzz(
          (onSubmit) => (
            <GoodForm gate={schema} onSubmit={onSubmit}>
              {(e) => (
                <>
                  <Field name="name" error={e.name} />
                  <div
                    aria-hidden
                    style={style}
                    onInput={(event) =>
                      held.add((event.target as HTMLInputElement).value)
                    }
                  >
                    <input name="website" tabIndex={-1} />
                  </div>
                </>
              )}
            </GoodForm>
          ),
          { schema, valid: { name: 'Ann', website: '' }, ignore, budget: 2 },
        );
      const report = await trapped();
      expect(report.notes).toEqual([
        "website: nobody can type into its input, which is out of sight. If it has to stay empty, add ignore: ['website'].",
      ]);
      cleanup?.();
      held.clear();
      const ignored = await trapped(['website']);
      expect(ignored.ok, formatFormFuzz(ignored)).toBe(true);
      expect([...held]).toEqual([]);
    });

    it('stays a text field where a person can see it', async () => {
      const schema = z.object({ name });
      const seen = (attributes: object) =>
        fuzz(
          (onSubmit) => (
            <GoodForm gate={schema} onSubmit={onSubmit}>
              {(e) => <Field name="name" error={e.name} {...attributes} />}
            </GoodForm>
          ),
          { schema, valid: { name: 'Ann' }, budget: 2 },
        );
      for (const attributes of [
        { tabIndex: -1 },
        { tabIndex: -1, 'aria-hidden': true },
        { style: { opacity: 0 } },
      ]) {
        const report = await seen(attributes);
        expect(report.fields[0]).toMatchObject({ type: 'text', reached: true });
        cleanup?.();
      }
    });
  });
});

describe('shrinking and waivers', () => {
  const schema = z.object({ website: z.url() });
  const render = (onSubmit: (v: unknown) => void) => (
    <GoodForm gate={schema} onSubmit={onSubmit}>
      {(e) => <Field name="website" type="url" error={e.website} />}
    </GoodForm>
  );
  const valid = { website: 'https://kiln.club' };

  it('shrinks a long input to the part that matters', async () => {
    const report = await fuzz(render, {
      schema,
      valid,
      only: ['website/scheme-data'],
    });
    expect(report.findings).toEqual([
      expect.objectContaining({ kind: 'suspect-accept', minimal: 'data:' }),
    ]);
  });

  it('waives a suspect accept through allow, and lists it', async () => {
    const report = await fuzz(render, {
      schema,
      valid,
      only: ['website/scheme-data'],
      allow: { website: ['scheme-data'] },
      shrink: false,
    });
    expect(report.ok).toBe(true);
    expect(report.summary.waived).toBe(1);
    expect(report.cases[0]!.outcome).toBe('waived');
  });
});

describe('other validators', () => {
  it('reads ArkType through Standard JSON Schema', async () => {
    const schema = type({ email: 'string.email' });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => <Field name="email" type="email" error={e.email} />}
        </GoodForm>
      ),
      { schema, valid: { email: 'ann@example.com' }, budget: 8 },
    );
    expect(report.notes).toEqual([]);
    expect(report.fields[0]).toMatchObject({
      group: 'email',
      limits: { format: 'email', required: true },
    });
    expect(report.ok, formatFormFuzz(report)).toBe(true);
  });

  it('falls back to the inputs’ own types for Valibot, and says so', async () => {
    const schema = v.object({
      name: v.pipe(v.string(), v.minLength(1, 'Name?')),
      tip: v.pipe(v.string(), v.regex(/^\d+$/, 'Tip?')),
    });
    const report = await fuzz(
      (onSubmit) => (
        <GoodForm gate={schema} onSubmit={onSubmit}>
          {(e) => (
            <>
              <Field name="name" error={e.name} />
              <Field name="tip" type="number" error={e.tip} />
            </>
          )}
        </GoodForm>
      ),
      {
        schema,
        valid: { name: 'Ann', tip: '2' },
        only: ['name/spaces', 'tip/locale-comma'],
        shrink: false,
      },
    );
    expect(report.problems).toEqual([]);
    expect(report.notes[0]).toMatch(
      /valibot schema has no Standard JSON Schema/,
    );
    expect(report.fields.map((f) => f.group)).toEqual(['text', 'number']);
    // Valibot's minLength(1) accepts spaces too.
    expect(causes(report)).toContain(
      'name: the schema accepts a blank value in a field that refuses an empty one',
    );
  });
});

describe('pageDriver', () => {
  it('agrees with Playwright on every case of a buggy form', async () => {
    const schema = z.object({
      name: z.string().min(1).max(40),
      email: z.email(),
      website: z.url().or(z.literal('')),
      tip: z.coerce.number().min(0).max(100),
    });
    const render = (onSubmit: (v: unknown) => void) => (
      <GoodForm gate={schema} onSubmit={onSubmit}>
        {(e) => (
          <>
            <Field name="name" maxLength={12} error={e.name} />
            <Field name="email" type="email" error={e.email} />
            <Field name="website" type="url" error={e.website} />
            <Field name="tip" type="number" error={e.tip} />
          </>
        )}
      </GoodForm>
    );
    const options = {
      schema,
      valid: { name: 'Ann', email: 'ann@example.com', website: '', tip: '2' },
      shrink: false as const,
    };
    const a = await fuzz(render, { ...options, driver: playwright() });
    cleanup?.();
    const b = await fuzz(render, { ...options, driver: pageDriver() });
    const view = (r: FormFuzzReport) =>
      r.cases.map((c) => [
        c.id,
        c.dom,
        c.outcome,
        c.findings.map((f) => f.cause),
      ]);
    expect(b.driver).toBe('page');
    expect(b.problems).toEqual([]);
    expect(view(b)).toEqual(view(a));
    expect(a.summary.findings).toBeGreaterThan(5);
  });
});
