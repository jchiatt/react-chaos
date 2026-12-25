import { describe, expect, it } from 'vitest';
import {
  benignRewrite,
  classify,
  cutsGrapheme,
  isSuspect,
  same,
  show,
  type Observation,
} from '../../src/forms/classify';

const ok = (output: unknown) => ({ ok: true, output, issues: [] });
const no = (message = 'Invalid') => ({ ok: false, issues: [message] });
const sentUi = {
  invalid: false,
  ariaInvalid: false,
  nativeInvalid: false,
  disabled: false,
  announced: false,
  submitted: true,
};
const blocked = { ...sentUi, invalid: true, submitted: false };

function observe(over: Partial<Observation>): Observation {
  return {
    id: 'field/tag',
    field: 'field',
    type: 'text',
    group: 'text',
    input: 'x',
    dom: 'x',
    emptyRejected: true,
    allowed: [],
    tag: 'tag',
    schema: { input: ok('x'), dom: ok('x') },
    ui: sentUi,
    mismatches: [],
    ...over,
  };
}

const kinds = (o: Partial<Observation>) =>
  classify(observe(o)).findings.map((f) => f.kind);

describe('classify', () => {
  it('passes a case where the schema, the form and the payload agree', () => {
    expect(classify(observe({}))).toEqual({
      rewrite: 'none',
      findings: [],
      waived: [],
      outcome: 'pass',
    });
  });

  it('passes a refusal the form announces', () => {
    const ui = {
      ...blocked,
      ariaInvalid: true,
      message: 'Too short.',
      announced: true,
    };
    expect(kinds({ schema: { input: no(), dom: no() }, ui })).toEqual([]);
  });

  it("passes a refusal the browser's own validation shows", () => {
    expect(
      kinds({
        schema: { input: no(), dom: no() },
        ui: { ...blocked, nativeInvalid: true },
      }),
    ).toEqual([]);
  });

  describe('silent-rewrite', () => {
    it('flags a number input that turned 1,5 into 15', () => {
      const judgement = classify(
        observe({
          id: 'tip/locale-comma',
          field: 'tip',
          type: 'number',
          group: 'number',
          input: '1,5',
          dom: '15',
          schema: { input: no(), dom: ok(15) },
        }),
      );
      expect(judgement.rewrite).toBe('changed');
      expect(judgement.findings).toEqual([
        expect.objectContaining({
          kind: 'silent-rewrite',
          cause: 'tip: the number input rewrites what it cannot read',
          case: 'tip/locale-comma',
        }),
      ]);
      expect(judgement.findings[0]!.message).toContain('"1,5" into "15"');
    });

    it('does not flag a rewrite the form tells the user about', () => {
      const ui = {
        ...blocked,
        ariaInvalid: true,
        message: 'Enter a number.',
        announced: true,
      };
      expect(
        kinds({
          type: 'number',
          input: '1,5',
          dom: '',
          schema: { input: no(), dom: no() },
          ui,
        }),
      ).toEqual([]);
    });

    it('does not flag a rewrite that keeps the meaning', () => {
      const j = classify(
        observe({
          type: 'number',
          input: '1.',
          dom: '1',
          schema: { input: ok(1), dom: ok(1) },
        }),
      );
      expect(j).toMatchObject({ rewrite: 'same', findings: [] });
    });

    it('flags maxlength cutting a character in half, as one cause', () => {
      const input = 'hi 👨‍👩‍👧‍👦';
      const j = classify(
        observe({
          input,
          dom: 'hi 👨‍',
          maxlength: 6,
          schema: { input: no('Too long'), dom: ok('hi 👨‍') },
        }),
      );
      expect(j.rewrite).toBe('truncated');
      expect(j.findings.map((f) => f.cause)).toEqual([
        'field: maxlength=6 splits characters',
      ]);
    });

    it('flags maxlength cutting text the schema allows', () => {
      const j = classify(
        observe({
          input: 'Annabelle',
          dom: 'Annabe',
          maxlength: 6,
          schema: { input: ok('Annabelle'), dom: ok('Annabe') },
        }),
      );
      expect(j.findings.map((f) => f.cause)).toEqual([
        'field: maxlength=6 cuts text the schema allows',
      ]);
    });

    it('does not flag maxlength cutting text the schema refuses anyway', () => {
      const j = classify(
        observe({
          input: 'Annabelle',
          dom: 'Annabe',
          maxlength: 6,
          schema: { input: no(), dom: ok('Annabe') },
        }),
      );
      expect(j).toMatchObject({ rewrite: 'truncated', findings: [] });
    });

    it('sees maxlength cutting after a pasted line break became a space', () => {
      const j = classify(
        observe({
          input: 'Ann\nLee',
          dom: 'Ann Le',
          maxlength: 6,
          schema: { input: ok('Ann\nLee'), dom: ok('Ann Le') },
        }),
      );
      expect(j.findings.map((f) => f.cause)).toEqual([
        'field: maxlength=6 cuts text the schema allows',
      ]);
    });

    it('treats line-break removal, email trimming and punycode as benign', () => {
      expect(benignRewrite('Ann\nLee', 'Ann Lee', 'text')).toBe(true);
      expect(benignRewrite('Ann\nLee', 'AnnLee', 'text')).toBe(true);
      expect(
        benignRewrite('  ann@example.com  ', 'ann@example.com', 'email'),
      ).toBe(true);
      expect(
        benignRewrite('ann@exämple.com', 'ann@xn--exmple-cua.com', 'email'),
      ).toBe(true);
      expect(benignRewrite('١٢', '12', 'number')).toBe(true);
      expect(benignRewrite('  Ann  ', 'Ann', 'text')).toBe(false);
      expect(benignRewrite('a\nb', 'a b', 'textarea')).toBe(false);
      // A password is a secret: no rewrite keeps its meaning.
      expect(benignRewrite('pass\nword', 'pass word', 'password')).toBe(false);
      expect(benignRewrite('pass\nword', 'password', 'password')).toBe(false);
      expect(benignRewrite('1,5', '15', 'number')).toBe(false);
    });
  });

  it('flags ui-accepts-invalid when the form submits what the schema refuses', () => {
    const j = classify(
      observe({
        input: 'ann@localhost',
        dom: 'ann@localhost',
        schema: { input: no('Invalid email'), dom: no('Invalid email') },
      }),
    );
    expect(j.findings).toEqual([
      expect.objectContaining({
        kind: 'ui-accepts-invalid',
        cause: 'field: the form submits values the schema refuses',
      }),
    ]);
    expect(j.findings[0]!.message).toContain('"Invalid email"');
  });

  it('flags ui-rejects-valid when the form refuses what the schema accepts', () => {
    expect(kinds({ ui: { ...blocked, nativeInvalid: true } })).toEqual([
      'ui-rejects-valid',
    ]);
    expect(
      kinds({ ui: { ...blocked, ariaInvalid: true, message: 'No.' } }),
    ).toEqual(['ui-rejects-valid']);
    expect(kinds({ ui: blocked })).toEqual(['ui-rejects-valid']);
  });

  describe('unannounced-error', () => {
    const refused = { schema: { input: no(), dom: no() } };
    it('flags a form that blocks without a word', () => {
      expect(
        classify(observe({ ...refused, ui: blocked })).findings[0],
      ).toMatchObject({
        kind: 'unannounced-error',
        cause: 'field: the form refuses without saying why',
      });
    });
    it('flags error text that is not linked, and a missing aria-invalid', () => {
      const j = classify(
        observe({
          ...refused,
          ui: { ...blocked, message: 'Enter your email.' },
        }),
      );
      expect(j.findings[0]).toMatchObject({
        kind: 'unannounced-error',
        cause: 'field: its error is not announced',
      });
      expect(j.findings[0]!.message).toContain('aria-invalid');
      expect(j.findings[0]!.message).toContain('"Enter your email."');
    });
    it('flags a linked message without aria-invalid', () => {
      const j = classify(
        observe({
          ...refused,
          ui: { ...blocked, message: 'Bad.', announced: true },
        }),
      );
      expect(j.findings[0]!.message).toContain(
        'missing aria-invalid="true" on the field',
      );
      expect(j.findings[0]!.message).not.toContain('link');
    });
  });

  describe('payload-mismatch', () => {
    it('flags a payload key that differs from the contract', () => {
      const j = classify(
        observe({
          input: '  Ann  ',
          dom: '  Ann  ',
          schema: { input: ok('Ann'), dom: ok('Ann') },
          mismatches: [{ key: 'field', sent: '  Ann  ', expected: 'Ann' }],
        }),
      );
      expect(j.findings).toEqual([
        expect.objectContaining({
          kind: 'payload-mismatch',
          cause: "field: the payload differs from the schema's value",
          message:
            'the form submitted "  Ann  " for "field", but the contract says "Ann"',
        }),
      ]);
    });
    it('names keys the form added or left out', () => {
      const j = classify(
        observe({
          mismatches: [
            { key: 'debug', sent: 'x', expected: undefined, presence: 'extra' },
            { key: 'y', sent: undefined, expected: 'ok', presence: 'missing' },
          ],
        }),
      );
      expect(j.findings[0]!.message).toBe(
        'the form submitted "x" for "debug", which the contract does not have; the form left out "y", which the contract says is "ok"',
      );
    });
    it('names a sibling key the edit corrupted', () => {
      const j = classify(
        observe({
          mismatches: [{ key: 'y', sent: 'CORRUPTED', expected: 'ok' }],
        }),
      );
      expect(j.findings[0]!.cause).toBe(
        'field: editing it changes "y" in the payload',
      );
    });
    it('does not compare a payload the form never sent', () => {
      expect(
        kinds({
          ui: blocked,
          schema: { input: no(), dom: no() },
          mismatches: [{ key: 'field', sent: 1, expected: 2 }],
        }),
      ).not.toContain('payload-mismatch');
    });
  });

  it('flags a valid value the form marks aria-invalid, even when it submits', () => {
    const j = classify(
      observe({
        ui: {
          ...sentUi,
          ariaInvalid: true,
          invalid: true,
          message: 'Invalid name',
          announced: true,
        },
      }),
    );
    expect(j.findings).toEqual([
      expect.objectContaining({
        kind: 'ui-rejects-valid',
        message:
          'the schema accepts "x" as "x", but the form submitted it but marked the field aria-invalid, saying "Invalid name"',
      }),
    ]);
  });

  it('treats a disabled submit with a linked error as an announced refusal', () => {
    const ui = {
      ...blocked,
      disabled: true,
      ariaInvalid: true,
      message: 'Required',
      announced: true,
    };
    expect(kinds({ schema: { input: no(), dom: no() }, ui })).toEqual([]);
    expect(
      kinds({
        schema: { input: no(), dom: no() },
        ui: { ...blocked, disabled: true },
      }),
    ).toEqual(['unannounced-error']);
    expect(kinds({ ui: { ...blocked, disabled: true } })).toEqual([
      'ui-rejects-valid',
    ]);
  });

  it('reports a crash and nothing else', () => {
    const j = classify(
      observe({ crash: 'threw TypeError: boom', ui: blocked }),
    );
    expect(j.findings).toEqual([
      expect.objectContaining({
        kind: 'crash',
        cause: 'field: the form crashes (TypeError: boom)',
        message: 'the form threw TypeError: boom',
      }),
    ]);
  });

  it('fingerprints a crash by its error, without the input it quotes', () => {
    const cause = (crash: string, input: string) =>
      classify(observe({ crash, input, dom: input, ui: blocked })).findings[0]!
        .cause;
    expect(cause("threw TypeError: bad name O'Brien", "O'Brien")).toBe(
      cause('threw TypeError: bad name Zoë', 'Zoë'),
    );
    expect(cause('threw TypeError: one', 'a')).not.toBe(
      cause('threw TypeError: two', 'a'),
    );
  });

  describe('suspect-accept', () => {
    it('flags a blank name in a field that refuses an empty one', () => {
      const j = classify(
        observe({
          input: '​',
          dom: '​',
          suspect: 'blank',
          schema: { input: ok('​'), dom: ok('​') },
        }),
      );
      expect(j.findings).toEqual([
        expect.objectContaining({ kind: 'suspect-accept' }),
      ]);
    });
    it('waives by tag, suspect name or case id', () => {
      for (const allowed of [['tag'], ['script-url'], ['field/tag']]) {
        const j = classify(
          observe({
            input: 'javascript:x',
            dom: 'javascript:x',
            suspect: 'script-url',
            allowed,
            schema: { input: ok('javascript:x'), dom: ok('javascript:x') },
          }),
        );
        expect(j).toMatchObject({ outcome: 'waived', findings: [] });
        expect(j.waived).toHaveLength(1);
      }
    });
    it('reads each suspect from the parsed value', () => {
      expect(isSuspect('blank', ok('   '), true, '   ')).toBe(true);
      expect(isSuspect('blank', ok('   '), false, '   ')).toBe(false);
      expect(isSuspect('empty-number', ok(0), false, '')).toBe(true);
      expect(isSuspect('empty-number', no(), false, '')).toBe(false);
      expect(
        isSuspect('script-url', ok(' JaVaScRiPt:alert(1)'), false, ''),
      ).toBe(true);
      expect(isSuspect('script-url', ok('https://kiln.club'), false, '')).toBe(
        false,
      );
      expect(isSuspect('hex-number', ok(16), false, '0x10')).toBe(true);
      // Chromium turns 0x10 into 010 in a number input: 10 is not a hex accept.
      expect(isSuspect('hex-number', ok(10), false, '010')).toBe(false);
      expect(isSuspect('non-finite', ok(Infinity), false, 'Infinity')).toBe(
        true,
      );
      expect(isSuspect('non-finite', ok(5), false, '5')).toBe(false);
      expect(
        isSuspect(
          'impossible-date',
          ok(new Date(2026, 2, 2)),
          false,
          '2026-02-30',
        ),
      ).toBe(true);
      expect(isSuspect('impossible-date', ok(''), false, '')).toBe(false);
    });
  });
});

describe('helpers', () => {
  it('finds cuts inside a grapheme', () => {
    const family = 'hi 👨‍👩‍👧‍👦';
    expect(cutsGrapheme(family, 6)).toBe(true);
    expect(cutsGrapheme(family, 3)).toBe(false);
    expect(cutsGrapheme('éx', 1)).toBe(true);
    expect(cutsGrapheme('🏺🏺', 2)).toBe(false);
    expect(cutsGrapheme('🏺🏺', 1)).toBe(true);
    expect(cutsGrapheme('abc', 0)).toBe(false);
  });

  it('compares payload values', () => {
    expect(same(NaN, NaN)).toBe(true);
    expect(same(0, -0)).toBe(true);
    expect(same(new Date(5), new Date(5))).toBe(true);
    expect(same({ a: [1] }, { a: [1] })).toBe(true);
    expect(same('15', 15)).toBe(false);
    expect(same(undefined, '')).toBe(false);
  });

  it('shows values for messages', () => {
    expect(show('a"b')).toBe('"a\\"b"');
    expect(show(-0)).toBe('-0');
    expect(show(new Date('2026-03-02T00:00:00Z'))).toBe('Date(2026-03-02)');
    expect(show(new Date(NaN))).toBe('Invalid Date');
    expect(show('🏺'.repeat(50))).toBe(`"${'🏺'.repeat(37)}…" (100 chars)`);
  });
});
