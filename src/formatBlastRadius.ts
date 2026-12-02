import type { BlastRadiusReport, BlastRadiusRow } from './blastRadius';

const MARK = {
  up: '●',
  down: '○',
  violation: '✗',
  unreached: '·',
} as const;

const OUTCOME: Record<BlastRadiusRow['outcome'], string> = {
  contained: '✓ contained',
  violated: '✗ violated',
  unreached: '? unreached, proves nothing',
};

/**
 * Prints a blast-radius report as a plain-text matrix for test output and CI
 * logs: one row per fault, one column per region, then each violation with
 * the query string that replays it.
 */
export function formatBlastRadius(report: BlastRadiusReport): string {
  const { summary } = report;
  const lines: string[] = [
    `Blast radius: ${summary.contained} of ${summary.faults} faults contained` +
      `, ${summary.violated} violated, ${summary.unreached} unreached.` +
      (report.ok ? ' OK' : ' NOT OK'),
  ];
  for (const problem of report.problems) lines.push(`! ${problem}`);

  if (report.rows.length && report.regions.length) {
    const regions = report.regions.map((region) => region.id);
    const faultWidth = Math.max(
      'fault \\ region'.length,
      ...report.rows.map((row) => row.fault.length),
    );
    const cell = (text: string, width: number) => text.padEnd(width);
    lines.push(
      '',
      [cell('fault \\ region', faultWidth), ...regions].join('  ').trimEnd(),
    );
    for (const row of report.rows) {
      const broken = new Set(row.violations.map((v) => v.region));
      const cells = regions.map((id) =>
        cell(
          row.outcome === 'unreached'
            ? MARK.unreached
            : broken.has(id)
              ? MARK.violation
              : MARK[row.regions[id] ?? 'down'],
          id.length,
        ),
      );
      const notes = [OUTCOME[row.outcome]];
      if (row.escaped) notes.push('escaped every boundary');
      lines.push(
        [cell(row.fault, faultWidth), ...cells, notes.join(', ')].join('  '),
      );
    }
    lines.push(
      '',
      `${MARK.up} up   ${MARK.down} down, allowed   ${MARK.violation} hypothesis broken   ${MARK.unreached} fault never fired`,
    );
  }

  if (report.violations.length) {
    lines.push('', 'Violations:');
    for (const row of report.rows) {
      for (const violation of row.violations) {
        lines.push(
          `  ${MARK.violation} ${violation.fault} → ${violation.region} (${violation.kind}): ${violation.message}`,
          `    replay: ${row.replay}`,
        );
      }
    }
  }
  return lines.join('\n');
}
