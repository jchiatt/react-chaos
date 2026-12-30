import type { BadResponsesReport, BadResponsesRow } from './badResponses';

const OUTCOME: Record<BadResponsesRow['outcome'], string> = {
  held: '✓ held',
  broken: '✗ broken',
  escaped: '✗ escaped every boundary',
  unreached: '? unreached, proves nothing',
};

/** What a reader should look at although it is no finding. */
function notes({ outcome, changed, unchanged, kept }: BadResponsesRow): string {
  if (outcome !== 'held') return '';
  const names = (regions: string[]) => `"${regions.join('", "')}"`;
  return [
    '',
    ...(changed ? [] : ['nothing changed after the response']),
    ...(unchanged.length
      ? [`${names(unchanged)} still as before the response`]
      : []),
    ...(kept.length ? [`${names(kept)} there from the start, as if kept`] : []),
  ].join(', ');
}

function mark(row: BadResponsesRow, region: string): string {
  const state = row.regions[region];
  if (state === undefined) return '·';
  if (state === 'up' && !row.findings.some((f) => f.region === region)) {
    return '●';
  }
  const allowed =
    row.outcome !== 'escaped' &&
    !row.findings.some((finding) => finding.region === region);
  return allowed ? '○' : '✗';
}

/**
 * Prints the report of `runBadResponses` as plain text, for the message of a
 * test or a log: one row per response, one column per region, then what broke.
 */
export function formatBadResponses(report: BadResponsesReport): string {
  const { summary, rows } = report;
  const lines = [
    (rows.length
      ? `Bad responses: ${summary.held} of ${summary.responses} held` +
        `, ${summary.broken} broken, ${summary.escaped} escaped, ${summary.unreached} unreached.`
      : 'Bad responses: none was tried.') + (report.ok ? ' OK' : ' NOT OK'),
    ...report.problems.map((problem) => `! ${problem}`),
  ];

  if (rows.length && report.regions.length) {
    const regions = report.regions.map(({ id }) => id);
    const corner = 'response \\ region';
    const width = Math.max(
      corner.length,
      ...rows.map(({ response }) => response.length),
    );
    lines.push('', [corner.padEnd(width), ...regions].join('  '));
    for (const row of rows) {
      lines.push(
        [
          row.response.padEnd(width),
          ...regions.map((id) => mark(row, id).padEnd(id.length)),
          OUTCOME[row.outcome] + notes(row),
        ].join('  '),
      );
    }
    lines.push(
      '',
      '● has content   ○ gone, allowed or with another part   ✗ broken   · not judged',
    );
    if (rows.some(({ outcome, changed }) => outcome === 'held' && !changed)) {
      lines.push(
        'Nothing changed: right if the response never comes, or if the page does not show it. Otherwise something may have held the answer already.',
      );
    }
  }

  if (report.findings.length) {
    // What broke the same way under several responses has one cause: say it once.
    const found = new Map<
      string,
      { what: string; message: string; when: string[] }
    >();
    for (const { response, region, kind, message } of report.findings) {
      const what = `${region ?? 'the whole page'} (${kind})`;
      const key = `${what} ${message}`;
      const same = found.get(key);
      if (same) same.when.push(response);
      else found.set(key, { what, message, when: [response] });
    }
    lines.push('', 'Findings:');
    for (const { what, message, when } of found.values()) {
      lines.push(`  ✗ ${what}, when: ${when.join(', ')}`, `    ${message}`);
    }
  }
  return lines.join('\n');
}
