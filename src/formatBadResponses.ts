import type {
  BadResponsesFinding,
  BadResponsesReport,
  BadResponsesRow,
} from './badResponses';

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

/** Findings that are told once. */
interface Found {
  regions: (string | null)[];
  kind: BadResponsesFinding['kind'];
  message: string;
  when: string[];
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
    // Parts that one response broke the same way are told together.
    const found = new Map<string, Found>();
    for (const { response, region, kind, message } of report.findings) {
      const name = `"${region}" `;
      const own = region !== null && message.startsWith(name);
      const what = own ? message.slice(name.length) : message;
      const key = JSON.stringify([response, kind, what, own || region]);
      const same = found.get(key);
      if (same) {
        same.regions.push(region);
        same.message = `Each ${what}`;
      } else {
        found.set(key, { regions: [region], kind, message, when: [response] });
      }
    }
    // What broke the same way under several responses has one cause: say it once.
    const told = new Map<string, Found>();
    for (const finding of found.values()) {
      const { regions, kind, message, when } = finding;
      const key = JSON.stringify([regions, kind, message]);
      const same = told.get(key);
      if (same) same.when.push(...when);
      else told.set(key, finding);
    }
    lines.push('', 'Findings:');
    for (const { regions, kind, message, when } of told.values()) {
      const shared =
        kind === 'gone' && regions.length > 1
          ? ' If one of them failed and the others went with it, give it an error boundary of its own.'
          : '';
      lines.push(
        `  ✗ ${regions.map((id) => id ?? 'the whole page').join(', ')} (${kind}), when: ${when.join(', ')}`,
        `    ${message}${shared}`,
      );
    }
  }
  return lines.join('\n');
}
