import { show } from './classify';
import type { FormFuzzCase, FormFuzzReport } from './types';

const verdict = (v: FormFuzzCase['schema']['dom']) =>
  v.ok ? `✓ ${show(v.output)}` : '✗';

/** One line for what a case entered, and what the schema, the form and the payload made of it. */
export function describeCase(c: FormFuzzCase): string {
  const entered =
    c.unset ??
    `${c.entry} ${c.dom === c.input ? show(c.input) : `${show(c.input)} → ${show(c.dom)}`}`;
  const ui = c.ui.submitted
    ? `sent ${show(c.sent)}`
    : `blocked${c.ui.message ? `, said "${c.ui.message}"` : ''}`;
  return `${entered}  schema ${verdict(c.schema.dom)}  form ${ui}`;
}

/**
 * Prints a form fuzz report for test output and CI logs: a summary line, any
 * problems, then each cause with an example case, and how to replay them.
 */
export function formatFormFuzz(report: FormFuzzReport): string {
  const { summary } = report;
  const out = [
    `fuzzForm ${report.seed} · ${report.browser} · ${report.driver} driver · ${summary.cases} cases · ` +
      `${summary.passed} passed · ${summary.findings} findings from ${summary.causes} causes` +
      (summary.waived ? ` · ${summary.waived} waived` : '') +
      (summary.skipped ? ` · ${summary.skipped} skipped` : '') +
      (report.unreached.length
        ? ` · ${report.unreached.length} fields unreached`
        : '') +
      ` · ${report.ok ? 'OK' : 'NOT OK'}`,
  ];
  for (const problem of report.problems) out.push(`! ${problem}`);
  for (const field of report.fields) {
    if (!field.reached && !field.choice)
      out.push(
        `? ${field.name} unreached: ${field.reason}. That proves nothing.`,
      );
  }
  // A note on a field stands by its findings, or here when it has none.
  const unseen = new Map(
    report.causes.flatMap(({ field }) => {
      const note = report.fields.find((f) => f.name === field)?.unseen;
      return note === undefined ? [] : [[field, note] as const];
    }),
  );
  const moved = new Set(unseen.values());
  for (const note of report.notes) if (!moved.has(note)) out.push(`· ${note}`);

  const byId = new Map(report.cases.map((c) => [c.id, c]));
  for (const cause of report.causes) {
    const example = byId.get(cause.example.case)!;
    const n = cause.cases.length;
    out.push(
      '',
      `✗ ${cause.cause} (${cause.kind}, ${n} ${n === 1 ? 'case' : 'cases'})`,
      ...(unseen.has(cause.field)
        ? [`    Do this first. ${unseen.get(cause.field)}`]
        : []),
      `    ${example.id}  ${describeCase(example)}`,
      `      ${cause.example.message}`,
    );
    if (cause.example.minimal !== undefined) {
      out.push(`      shrunk to ${show(cause.example.minimal)}`);
    }
    if (n > 1) out.push(`    also: ${cause.cases.slice(1).join(', ')}`);
  }
  for (const c of report.cases) {
    if (c.outcome === 'skipped') out.push(`- ${c.id} skipped: ${c.skipped}`);
  }
  if (report.replay.length) {
    out.push(
      '',
      `replay: fuzzForm({ ..., only: ${JSON.stringify(report.replay)} })`,
    );
  }
  return out.join('\n');
}
