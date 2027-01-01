import type { CellStatus, GalleryCell, GalleryReport } from './types';

const MARK: Record<CellStatus, string> = {
  clean: '✓',
  broken: '✗',
  unreached: '?',
  'n/a': '—',
};

/**
 * Prints a gallery report as plain text for test output and CI logs: a
 * matrix of cases by conditions, then every finding with the value that
 * caused it and the query string that replays it.
 */
export function formatGallery(report: GalleryReport): string {
  const { summary } = report;
  const lines = [
    `Disaster gallery, seed "${report.seed}": ${summary.cases} cases × ${report.conditions.length} conditions. ` +
      `${summary.clean} clean, ${summary.broken} broken, ${summary.unreached} unreached, ${summary.notApplicable} n/a. ` +
      `${summary.findings} finding${summary.findings === 1 ? '' : 's'}.` +
      (report.ok ? ' OK' : ' NOT OK'),
  ];
  for (const problem of report.problems) lines.push(`! ${problem}`);

  if (report.cases.length) {
    const byKey = new Map(
      report.cells.map((cell) => [`${cell.case}\u0000${cell.condition}`, cell]),
    );
    const caseWidth = Math.max(
      'case \\ condition'.length,
      ...report.cases.map((c) => c.id.length),
    );
    lines.push(
      '',
      ['case \\ condition'.padEnd(caseWidth), ...report.conditions].join('  '),
    );
    for (const c of report.cases) {
      const cells = report.conditions.map((condition) => {
        const cell = byKey.get(`${c.id}\u0000${condition}`);
        const own = cell ? cell.findings.filter((f) => !f.inBase).length : 0;
        const mark = cell ? MARK[cell.status] + (own ? own : '') : ' ';
        return mark.padEnd(condition.length);
      });
      lines.push([c.id.padEnd(caseWidth), ...cells].join('  ').trimEnd());
    }
    lines.push(
      '',
      '✓ clean  ✗ broken (count new to this column)  ? unreached, proves nothing  — not applicable',
    );
  }

  const broken = report.cells.filter((cell) =>
    cell.findings.some((f) => !f.inBase),
  );
  if (broken.length) lines.push('');
  const hinted = new Set<string>();
  for (const cell of broken) {
    for (const finding of cell.findings) {
      if (finding.inBase) continue;
      lines.push(
        `✗ ${cell.case} × ${cell.condition}: ${finding.kind} ${finding.selector}: ${finding.detail}`,
      );
      if (finding.rows) lines.push(`    ${finding.rows}`);
    }
    const values = describeValues(cell);
    if (values) lines.push(`    ${values}`);
    lines.push(`    replay ${cell.replay}`);
    // Once for a case: it says the same under each condition.
    if (cell.hint && !hinted.has(cell.case)) {
      hinted.add(cell.case);
      const [first, ...more] = cell.hint.split('\n').flatMap(wrap);
      lines.push(
        `    hint: ${first}`,
        ...more.map((line) => `          ${line}`),
      );
    }
  }

  const unreached = report.cells.filter((cell) => cell.unreached.length);
  if (unreached.length) lines.push('');
  for (const cell of unreached)
    for (const reason of cell.unreached)
      lines.push(
        `? ${cell.case} × ${cell.condition}: ${reason}. Not counted as a pass.`,
      );
  return lines.join('\n');
}

function describeValues(cell: GalleryCell): string {
  if (cell.condition === 'base') return '';
  return Object.entries(cell.values)
    .map(([slot, value]) => `${slot} = ${JSON.stringify(shorten(value))}`)
    .join(', ');
}

/** Lines of at most 86 characters, so that none is wider than the table, with its indent. */
function wrap(text: string): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > 86) {
      lines.push(line);
      line = '';
    }
    line += (line && ' ') + word;
  }
  return [...lines, line];
}

function shorten(text: string): string {
  const chars = Array.from(text);
  return chars.length > 60 ? `${chars.slice(0, 59).join('')}…` : text;
}
