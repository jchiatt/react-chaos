import { type } from 'arktype';
import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CORPUS, casesFor, type CorpusField } from '../../src/forms/corpus';
import { readSchemaShape } from '../../src/forms/fields';
import { formatFormFuzz } from '../../src/forms/format';
import { fuzzForm } from '../../src/forms/run';
import { shrinkInput } from '../../src/forms/shrink';
import type { FormFuzzCase, FormFuzzReport } from '../../src/forms/types';
import { vitestDriver } from '../../src/forms/drivers';

const field = (over: Partial<CorpusField> = {}): CorpusField => ({
  type: 'text',
  group: 'text',
  limits: { required: true },
  ...over,
});

describe('the corpus', () => {
  it('has a unique tag and a reason for every entry in each group', () => {
    for (const group of [
      'text',
      'email',
      'url',
      'tel',
      'number',
      'date',
    ] as const) {
      const tags = CORPUS.filter((e) => e.groups.includes(group)).map(
        (e) => e.tag,
      );
      expect(new Set(tags).size, group).toBe(tags.length);
    }
    for (const entry of CORPUS) expect(entry.about, entry.tag).toMatch(/[.?]$/);
  });

  it('names cases field/tag and aims boundaries at the limits', () => {
    const cases = casesFor(
      'name',
      field({
        limits: {
          required: true,
          minLength: 2,
          maxLength: 5,
          maxlengthAttribute: 8,
        },
      }),
    );
    const byTag = Object.fromEntries(cases.map((c) => [c.tag, c]));
    expect(byTag['zwj-family']!.id).toBe('name/zwj-family');
    expect(byTag['min-length-1']!.input).toHaveLength(1);
    expect(byTag['max-length']!.input).toHaveLength(5);
    expect(byTag['max-length+1']!.input).toHaveLength(6);
    expect(byTag['maxlength-overflow']!.input).toHaveLength(12);
    expect(byTag['maxlength-zwj']!.input.startsWith('Annab')).toBe(true);
    expect(byTag['max-length']!.exact).toBe(true);
    expect(byTag['newline-insert']!.entry).toBe('insert');
    expect(byTag['quotes']!.entry).toBe('type');
  });

  it('leaves out boundaries without limits', () => {
    const tags = casesFor('name', field()).map((c) => c.tag);
    expect(tags).not.toContain('max-length');
    expect(tags).not.toContain('maxlength-zwj');
    expect(tags).toContain('zwj-family');
  });

  it('leaves out boundaries too long to build, and lists them', () => {
    const omitted: string[] = [];
    const cases = casesFor(
      'name',
      field({
        limits: {
          required: true,
          maxLength: Number.MAX_SAFE_INTEGER,
          maxlengthAttribute: 524_288,
        },
      }),
      omitted,
    );
    expect(omitted.sort()).toEqual([
      'name/max-graphemes',
      'name/max-length',
      'name/max-length+1',
      'name/maxlength-overflow',
      'name/maxlength-zwj',
    ]);
    expect(cases.some((c) => c.tag === 'empty')).toBe(true);
  });

  it('gives number fields the number corpus, with limits', () => {
    const cases = casesFor(
      'tip',
      field({
        type: 'number',
        group: 'number',
        limits: { required: true, minimum: 0, maximum: 100, integer: true },
      }),
    );
    const inputs = Object.fromEntries(cases.map((c) => [c.tag, c.input]));
    expect(inputs).toMatchObject({
      'locale-comma': '1,5',
      hex: '0x10',
      'empty-number': '',
      'minimum-1': '-1',
      'maximum+1': '101',
      fraction: '1.5',
    });
    expect(cases.some((c) => c.tag === 'zwj-family')).toBe(false);
  });

  it('fills date inputs instead of typing into them', () => {
    const cases = casesFor('born', field({ type: 'date', group: 'date' }));
    expect(cases.length).toBeGreaterThan(3);
    expect(cases.every((c) => c.entry === 'fill' && c.exact)).toBe(true);
  });
});

describe('reading the schema', () => {
  it('reads Zod 4 fields, formats and limits', () => {
    const shape = readSchemaShape(
      z.object({
        name: z.string().trim().min(1).max(40),
        email: z.email(),
        website: z.url().or(z.literal('')),
        tip: z.coerce.number().min(0).max(100).optional(),
        age: z.number().int(),
      }),
    );
    expect(shape.note).toBeUndefined();
    expect(shape.fields).toEqual([
      expect.objectContaining({
        name: 'name',
        required: true,
        type: 'string',
        minLength: 1,
        maxLength: 40,
      }),
      expect.objectContaining({ name: 'email', format: 'email' }),
      expect.objectContaining({ name: 'website', format: 'uri' }),
      expect.objectContaining({
        name: 'tip',
        required: false,
        type: 'number',
        minimum: 0,
        maximum: 100,
      }),
      expect.objectContaining({ name: 'age', type: 'integer' }),
    ]);
  });

  it('asks Zod to leave types it cannot describe open, instead of failing', () => {
    const shape = readSchemaShape(
      z.object({ born: z.coerce.date(), name: z.string().max(3) }),
    );
    expect(shape.fields?.map((f) => f.name)).toEqual(['born', 'name']);
  });

  it('reads ArkType through the same interface', () => {
    const shape = readSchemaShape(
      type({ name: 'string > 0', email: 'string.email', 'tip?': 'number' }),
    );
    expect(shape.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'email',
          format: 'email',
          required: true,
        }),
        expect.objectContaining({
          name: 'tip',
          type: 'number',
          required: false,
        }),
      ]),
    );
  });

  it('notes a schema without Standard JSON Schema, such as plain Valibot', () => {
    const shape = readSchemaShape(v.object({ name: v.string() }));
    expect(shape.fields).toBeUndefined();
    expect(shape.note).toMatch(/valibot schema has no Standard JSON Schema/);
  });
});

describe('shrinkInput', () => {
  it('deletes characters while the finding still shows', async () => {
    const result = await shrinkInput(
      'xxjavascript:alert(1)yy',
      async (s) => /^javascript:/i.test(s),
      64,
    );
    expect(result.minimal).toBe('javascript:');
  });

  it('never splits a surrogate pair', async () => {
    const seen: string[] = [];
    await shrinkInput(
      'a🏺b🏺c',
      async (s) => (seen.push(s), s.includes('🏺')),
      64,
    );
    for (const s of seen)
      expect(s).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('stops at the step limit', async () => {
    let calls = 0;
    const result = await shrinkInput(
      'abcdefghijklmnop',
      async () => (calls++, false),
      5,
    );
    expect(calls).toBe(5);
    expect(result).toEqual({ minimal: 'abcdefghijklmnop', steps: 5 });
  });
});

describe('fuzzForm', () => {
  it('refuses to run in jsdom', async () => {
    await expect(
      fuzzForm({
        seed: 's',
        schema: z.object({}),
        form: document.createElement('form'),
        driver: {
          name: 'x',
          type: async () => {},
          insert: async () => {},
          fill: async () => {},
          press: async () => {},
          click: async () => {},
        },
        valid: {},
        sent: () => undefined,
      }),
    ).rejects.toThrow(/refuses to run in jsdom/);
  });

  it('explains how to register the commands when vitestDriver lacks them', () => {
    expect(() => vitestDriver({})).toThrow(/commands: formFuzzCommands/);
  });
});

describe('formatFormFuzz', () => {
  const kase = (over: Partial<FormFuzzCase>): FormFuzzCase => ({
    id: 'tip/locale-comma',
    field: 'tip',
    tag: 'locale-comma',
    about: '',
    entry: 'type',
    input: '1,5',
    dom: '15',
    rewrite: 'changed',
    schema: {
      input: { ok: false, issues: ['NaN'] },
      dom: { ok: true, output: 15, issues: [] },
    },
    ui: {
      invalid: false,
      ariaInvalid: false,
      disabled: false,
      nativeInvalid: false,
      announced: false,
      submitted: true,
    },
    sent: 15,
    outcome: 'finding',
    findings: [],
    waived: [],
    ...over,
  });

  it('prints causes with an example, problems, unreached fields and the replay', () => {
    const finding = {
      kind: 'silent-rewrite' as const,
      cause: 'tip: the number input rewrites what it cannot read',
      case: 'tip/locale-comma',
      field: 'tip',
      message: 'the number input turned "1,5" into "15"',
      input: '1,5',
    };
    const report: FormFuzzReport = {
      ok: false,
      seed: 'signup-1',
      browser: 'chromium 159',
      driver: 'playwright',
      fields: [
        {
          name: 'plan',
          reached: false,
          reason: 'its element is a <select>',
          limits: { required: true },
        },
      ],
      cases: [
        kase({ findings: [finding] }),
        kase({
          id: 'tip/hex',
          input: '0x10',
          dom: '010',
          findings: [{ ...finding, case: 'tip/hex' }],
        }),
      ],
      findings: [finding, { ...finding, case: 'tip/hex' }],
      causes: [
        {
          cause: finding.cause,
          kind: finding.kind,
          field: 'tip',
          example: finding,
          cases: ['tip/locale-comma', 'tip/hex'],
        },
      ],
      problems: [],
      notes: [],
      unreached: ['plan'],
      summary: {
        cases: 2,
        passed: 0,
        findings: 2,
        causes: 1,
        waived: 0,
        skipped: 0,
      },
      replay: ['tip/locale-comma'],
    };
    expect(formatFormFuzz(report)).toBe(
      [
        'fuzzForm signup-1 · chromium 159 · playwright driver · 2 cases · 0 passed · 2 findings from 1 causes · 1 fields unreached · NOT OK',
        '? plan unreached: its element is a <select>. That proves nothing.',
        '',
        '✗ tip: the number input rewrites what it cannot read (silent-rewrite, 2 cases)',
        '    tip/locale-comma  type "1,5" → "15"  schema ✓ 15  form sent 15',
        '      the number input turned "1,5" into "15"',
        '    also: tip/hex',
        '',
        'replay: fuzzForm({ ..., only: ["tip/locale-comma"] })',
      ].join('\n'),
    );
  });
});
