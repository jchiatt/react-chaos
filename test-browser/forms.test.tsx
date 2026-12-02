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
          'the form submitted "  Ann Lee  ", but the schema parses "  Ann Lee  " as "Ann Lee"',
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
      plan: z.enum(['clay', 'glaze']),
      referral: z.string().optional(),
    });
    const render = (onSubmit: (v: unknown) => void) => (
      <GoodForm gate={wide} onSubmit={onSubmit}>
        {(e) => (
          <>
            <Field name="email" type="email" error={e.email} />
            <select name="plan" defaultValue="clay">
              <option>clay</option>
              <option>glaze</option>
            </select>
          </>
        )}
      </GoodForm>
    );
    const report = await fuzz(render, {
      schema: wide,
      valid: { email: 'ann@example.com', plan: 'clay' },
      budget: 3,
    });
    expect(report.unreached).toEqual(['plan', 'referral']);
    expect(report.fields.find((f) => f.name === 'plan')!.reason).toBe(
      'its element is a <select>',
    );
    expect(report.ok).toBe(false);
    expect(formatFormFuzz(report)).toContain(
      '? referral unreached: the form has no input named "referral". That proves nothing.',
    );
    cleanup?.();
    const ignored = await fuzz(render, {
      schema: wide,
      valid: { email: 'ann@example.com', plan: 'clay' },
      ignore: ['plan', 'referral'],
      only: ['email/plus'],
    });
    expect(ignored.unreached).toEqual([]);
    expect(ignored.ok).toBe(true);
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
