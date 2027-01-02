import type { OldTabReport, OldTabRow } from './oldTab';

const DEPLOY: Record<OldTabRow['deploy'], string> = {
  '404': 'the missing files answer 404',
  page: "the missing files answer 200 with the app's page",
  'old page': 'no reload loop, when a reload still gets the old page',
};
const HINT = 'To read what is new: runOldTab(browser, { ..., screen: true })';
const MARK = { held: '✓', broken: '✗', unreached: '?' };

const list = (files: string[]) =>
  files.length > 6
    ? `${files.slice(0, 5).join(', ')} and ${files.length - 5} more`
    : files.join(', ');

function held(row: OldTabRow, kept: number): string {
  const times = row.reloads === 1 ? 'once' : `${row.reloads} times`;
  if (row.deploy === 'old page')
    return `the page loaded again ${times} and then stopped. Nobody can go on here, so that is not counted`;
  return (
    `the page loaded again ${times}${row.recovered ? ', after `recover`' : ''}` +
    (row.again ? ', and the person had to do it a second time' : '') +
    (kept ? '. What was typed is still there' : '')
  );
}

const seen = ({ news, screen }: Pick<OldTabRow, 'news' | 'screen'>) =>
  !news
    ? 'nothing new on the screen'
    : screen === undefined
      ? 'something new is on the screen'
      : `new on the screen: "${screen}"`;

/**
 * Prints the report of `runOldTab` as plain text, for the message of a test or
 * a log: the files that were gone, then what the person met after each kind
 * of deploy. */
export function formatOldTab(report: OldTabReport): string {
  const { rows, files } = report;
  // The last row has a question of its own, so it gets words of its own.
  const deploys = rows.filter(({ deploy }) => deploy !== 'old page');
  const count = (outcome: OldTabRow['outcome']) =>
    deploys.filter((row) => row.outcome === outcome).length;
  const loop = rows.find(({ deploy }) => deploy === 'old page');
  const after =
    loop?.outcome === 'held'
      ? ', no reload loop'
      : loop?.outcome !== 'broken'
        ? ''
        : loop.findings.some(({ kind }) => kind === 'loop')
          ? ', and a reload loop'
          : ', and a blank page after a reload';
  const out = [
    'Old tab: ' +
      (rows.length
        ? `${count('held')} of ${deploys.length} held, ${count('broken')} broken, ${count('unreached')} unreached${after}.`
        : 'no deploy was tried.') +
      (report.ok ? ' OK' : ' NOT OK'),
    ...report.problems.map((problem) => `! ${problem}`),
  ];
  const unread = ({ news, screen }: Pick<OldTabRow, 'news' | 'screen'>) =>
    news && screen === undefined;
  if (!rows.length) {
    if (report.news) out.push(seen(report));
    if (unread(report)) out.push(HINT);
    return out.join('\n');
  }

  out.push(`Gone after the deploy: ${list(files)}`);
  if (report.elsewhere.length)
    out.push(`On another origin, so not tested: ${list(report.elsewhere)}`);
  for (const row of rows) {
    out.push('', `${MARK[row.outcome]} ${DEPLOY[row.deploy]}`);
    if (row.outcome === 'held') out.push(`    ${held(row, report.kept)}`);
    if (row.why) out.push(`    unreached, proves nothing: ${row.why}`);
    for (const { kind, message } of row.findings)
      out.push(`    ${kind}: ${message}`);
    const some = files.filter((file) => row.missing.includes(file));
    if (row.outcome === 'broken' && some.length && some.length < files.length)
      out.push(`    the old tab asked for: ${list(some)}`);
    const blank = row.findings.some(({ kind }) => kind === 'blank');
    if ((row.outcome !== 'held' || row.deploy === 'old page') && !blank)
      out.push(`    ${seen(row)}`);
    if (
      row.deploy === 'page' &&
      row.outcome === 'broken' &&
      rows.some((other) => other.deploy === '404' && other.outcome === 'held')
    )
      out.push(
        "    This happens on hosts that answer every unknown address with the app's page.",
        "    If yours answers 404, leave it out: missing: ['404']",
      );
  }
  if (!report.ok && rows.some(unread)) out.push('', HINT);
  if (!report.kept)
    out.push(
      '',
      'Nothing was named in `keep`, so nobody looked whether typed text was lost.',
    );
  return out.join('\n');
}
