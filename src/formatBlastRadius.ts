import {
  unjudged,
  type BlastRadiusReport,
  type BlastRadiusRow,
  type RecoveryReport,
  type RecoveryViolation,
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

/** What a message says of its part, without the name. */
const unnamed = ({ region, message }: RecoveryViolation) =>
  message.replace(`"${region}" `, () => '');

/** Whether a part that is stuck was still up after the crash, and lost on the way back. */
const survived = (violation: RecoveryViolation) =>
  unnamed(violation).startsWith('survived ');

/** What the violations of one cause have in common, and no other violation has. */
function causesOf(row: SweepRow, problems: string[]) {
  const named = (is: (violation: RecoveryViolation) => boolean) =>
    row.violations.filter(is).map((violation) => violation.region);
  // What fell with this crash. A part that was down before it did not.
  const skip = unjudged(row, problems);
  const fell = Object.keys(row.regions).filter(
    (id) => row.regions[id] === 'down' && !skip.includes(id),
  );
  const spread = named(({ kind }) => kind === 'spread');
  const together = [...new Set([...fell, ...spread])].sort();
  return (violation: RecoveryViolation): string => {
    const { kind } = violation;
    if (kind === 'half-alive') {
      const without = unnamed(violation);
      const parts = named((v) => v.kind === kind && unnamed(v) === without);
      return JSON.stringify([kind, without, parts]);
    }
    if (kind === 'stuck') {
      const lost = survived(violation);
      const parts = named((v) => v.kind === kind && survived(v) === lost);
      return JSON.stringify([kind, lost, parts]);
    }
    return JSON.stringify([kind, together]);
  };
}

/** One cause in four lines: what it covers, what happened, what to do and how to see it. */
function tell(
  what: string,
  kind: RecoveryViolation['kind'] | 'escaped',
  crashes: SweepRow[],
  fact: string,
  advice: string,
): string[] {
  const which = crashes.length > 1 ? 'any of these' : 'this';
  return [
    `  ${MARK.violation} ${what} (${kind}), when ${which} crashes: ${crashes.map((row) => row.fault).join(', ')}`,
    `    ${fact}`,
    `    ${advice}`,
    replayLine(kind, crashes.map((row) => row.replay).join('  ')),
  ];
}

const tellEscaped = (crashes: SweepRow[]) =>
  tell(
    'the whole page',
    'escaped',
    crashes,
    'No error boundary caught it, so the whole page went down.',
    'Put one around each part that can fail alone, and one around parts that are no use apart: https://reactchaos.dev/docs/error-boundaries',
  );

/** Violations of one cause. */
function tellTogether(
  violations: RecoveryViolation[],
  rows: SweepRow[],
  regions: string[],
): string[] {
  const [first] = violations as [RecoveryViolation];
  const { kind, message, fault } = first;
  const crashes = rows.filter((row) =>
    violations.some((violation) => violation.fault === row.fault),
  );
  const parts = [...new Set(violations.map(({ region }) => region))].sort(
    (a, b) => regions.indexOf(a) - regions.indexOf(b),
  );
  const [part] = parts;

  let fact: string;
  let advice: string;
  if (kind === 'spread') {
    fact =
      parts.length === 1
        ? `"${part}" went down each time, although the crash was outside it.`
        : crashes.length > 1
          ? 'All of these parts went down each time, not only the one that crashed.'
          : `All of these parts went down, although "${fault}" is outside them.`;
    // Parts can fall together without a shared boundary, and the report cannot tell.
    advice =
      'If one error boundary holds what crashed and all of these, give each part its own. If your app removes or disables them together, change that. Parts that are no use apart can say so with requires.';
  } else if (kind === 'half-alive') {
    fact = parts.length > 1 ? `Each ${unnamed(first)}` : message;
    advice =
      'Put one error boundary around them together, or disable what stayed up meanwhile, and say so with available.';
  } else {
    fact =
      (parts.length > 1 ? 'Each' : `"${part}"`) +
      (survived(first)
        ? ' survived the crash, but was lost while recovering.'
        : ' went down, and did not come back.');
    advice =
      'Trying again has to bring every part back. If nothing has to come back after these crashes, list them in except.';
  }
  return tell(parts.join(', '), kind, crashes, fact, advice);
}

/** The link never ends the fault, so "Try again" fails there too. */
const replayLine = (kind: string, replay: string) =>
  kind === 'stuck'
    ? `    the crash, not the way back: ${replay}`
    : `    replay: ${replay}`;

/**
 * Whether violations of one cause are told together: when one by one they
 * would name a crash or a part twice. Otherwise each stands for itself.
 */
const isRepeated = (violations: RecoveryViolation[]) =>
  (['fault', 'region'] as const).some(
    (key) => new Set(violations.map((v) => v[key])).size < violations.length,
  );

/**
 * Prints the report of `runBlastRadius` or `runRecovery` as a plain-text matrix
 * for test output and CI logs: one row per fault, one column per region, then
 * what broke and the query string that replays it. Violations with one cause,
 * such as crashes that nothing catches, are told once.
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
      : rows.some((row) => unjudged(row, report.problems).length)
        ? `${MARK.down} down, allowed or not judged`
        : `${MARK.down} down, allowed`;
    lines.push(
      '',
      `${MARK.up} up   ${down}   ${MARK.violation} hypothesis broken   ${MARK.unreached} not reached`,
    );
  }

  // Crashes that nothing caught have one cause, and the report is sure of it.
  const escaped = rows.filter((row) => row.outcome === 'escaped');
  const all = rows.flatMap((row) => {
    if (row.outcome === 'escaped') return [];
    const causeOf = causesOf(row, report.problems);
    return row.violations.map((violation) => ({
      row,
      violation,
      cause: causeOf(violation),
    }));
  });
  const byCause = new Map<string, RecoveryViolation[]>();
  for (const { violation, cause } of all) {
    const same = byCause.get(cause);
    if (same) same.push(violation);
    else byCause.set(cause, [violation]);
  }
  if (escaped.length || all.length) lines.push('', 'Violations:');
  if (escaped.length) lines.push(...tellEscaped(escaped));
  const regions = report.regions.map(({ id }) => id);
  const told = new Set<string>();
  for (const { row, violation, cause } of all) {
    const same = byCause.get(cause)!;
    if (!isRepeated(same)) {
      lines.push(
        `  ${MARK.violation} ${violation.fault} → ${violation.region} (${violation.kind}): ${violation.message}`,
        replayLine(violation.kind, row.replay),
      );
    } else if (!told.has(cause)) {
      told.add(cause);
      lines.push(...tellTogether(same, rows, regions));
    }
  }
  return lines.join('\n');
}
