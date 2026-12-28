import {
  holdsUnjudged,
  type BlastRadiusReport,
  type BlastRadiusRow,
  type RecoveryReport,
  type SweepRow,
} from './blastRadius';

const MARK = {
  up: '●',
  down: '○',
  back: '↑',
  violation: '✗',
  unreached: '·',
} as const;

const OUTCOME: Record<BlastRadiusRow['outcome'], string> = {
  contained: '✓ contained',
  violated: '✗ violated',
  escaped: '✗ escaped every boundary',
  unreached: '? unreached, proves nothing',
};

/** What a row of `runRecovery` says of the way back; nothing in one of `runBlastRadius`. */
function wayBack({ outcome, recovery, violations }: SweepRow): string {
  if (recovery === undefined || outcome === 'unreached') return '';
  if (violations.some(({ kind }) => kind === 'stuck')) return ', stuck';
  if (!recovery) return ', way back not checked';
  // A region that is down and not stuck is one that could not be judged.
  const unknown = Object.keys(recovery).filter((id) => recovery[id] === 'down');
  return unknown.length
    ? `, way back of "${unknown.join('", "')}" not checked`
    : ', nothing stuck';
}

/**
 * Prints the report of `runBlastRadius` or `runRecovery` as a plain-text matrix
 * for test output and CI logs: one row per fault, one column per region, then
 * each violation with the query string that replays it.
 */
export function formatBlastRadius(
  report: BlastRadiusReport | RecoveryReport,
): string {
  const { summary } = report;
  const rows: SweepRow[] = report.rows;
  const lines: string[] = [
    `Blast radius: ${summary.contained} of ${summary.faults} faults contained` +
      `, ${summary.violated} violated, ${summary.escaped} escaped, ${summary.unreached} unreached.` +
      (report.ok ? ' OK' : ' NOT OK'),
  ];
  for (const problem of report.problems) lines.push(`! ${problem}`);

  if (rows.length && report.regions.length) {
    const regions = report.regions.map((region) => region.id);
    const faultWidth = Math.max(
      'fault \\ region'.length,
      ...rows.map((row) => row.fault.length),
    );
    const cell = (text: string, width: number) => text.padEnd(width);
    lines.push(
      '',
      [cell('fault \\ region', faultWidth), ...regions].join('  ').trimEnd(),
    );
    for (const row of rows) {
      const broken = new Set(row.violations.map((v) => v.region));
      const cells = regions.map((id) =>
        cell(
          row.outcome === 'unreached'
            ? MARK.unreached
            : broken.has(id)
              ? MARK.violation
              : row.regions[id] === 'down' && row.recovery?.[id] === 'up'
                ? MARK.back
                : MARK[row.recovery?.[id] ?? row.regions[id] ?? 'down'],
          id.length,
        ),
      );
      lines.push(
        [
          cell(row.fault, faultWidth),
          ...cells,
          OUTCOME[row.outcome] + wayBack(row),
        ].join('  '),
      );
    }
    const down = rows.some((row) => row.recovery !== undefined)
      ? `${MARK.back} down, then up again   ${MARK.down} down, way back not checked`
      : rows.some((row) => holdsUnjudged(row, report.problems))
        ? `${MARK.down} down, allowed or not judged`
        : `${MARK.down} down, allowed`;
    lines.push(
      '',
      `${MARK.up} up   ${down}   ${MARK.violation} hypothesis broken   ${MARK.unreached} not reached`,
    );
  }

  if (report.violations.length) {
    lines.push('', 'Violations:');
    for (const row of rows) {
      for (const violation of row.violations) {
        lines.push(
          `  ${MARK.violation} ${violation.fault} → ${violation.region} (${violation.kind}): ${violation.message}`,
          // The link never ends the fault, so "Try again" fails there too.
          violation.kind === 'stuck'
            ? `    the crash, not the way back: ${row.replay}`
            : `    replay: ${row.replay}`,
        );
      }
    }
  }
  return lines.join('\n');
}
