import type { BadResponsesReport, BadResponsesRow } from './badResponses';

const WHY = 'formatBadResponses(report) says why.';

/**
 * Prints what people read under each bad response where it is not what they
 * read with the normal ones, for an inline snapshot:
 * `expect(formatWords(report)).toMatchInlineSnapshot()`. It judges nothing. The
 * first run writes the words into your test, for you to read.
 */
export function formatWords({ problems, rows }: BadResponsesReport): string {
  if (!rows.length) return `\nNo bad response was tried. ${WHY}\n`;
  const unreached = rows.filter(({ outcome }) => outcome === 'unreached');
  const said = rows.map((row) =>
    [row.response, ...whatIsRead(row).map((line) => `  ${line}`)].join('\n'),
  );
  // Each unreached row has a problem, and says so in its place.
  if (problems.length > unreached.length) {
    said.unshift(
      `! Something went wrong in this test, so these may not be the right words. ${WHY}`,
    );
  }
  // Vitest and Jest put quotes around it, which so stand on lines of their own.
  return `\n${said.join('\n\n')}\n`;
}

function whatIsRead({ outcome, words }: BadResponsesRow): string[] {
  if (outcome === 'unreached') {
    return [`Nothing is known: this response was not really tried. ${WHY}`];
  }
  if (outcome === 'escaped') {
    return ['Nobody can read anything: an error took the whole page down.'];
  }
  if (!words) {
    return [
      'The words are not in this copy. Give formatWords the report that runBadResponses made.',
    ];
  }
  // Parts that say the same are told together.
  const parts = new Map<string, string[]>();
  for (const { region, text, normally } of words) {
    // A part that only this page has is worth telling for its words alone.
    if (normally === null && !text) continue;
    const says =
      text === null
        ? 'gone from the page'
        : region !== null && !text
          ? 'blank, with nothing to see'
          : whatIsNew(linesOf(normally), linesOf(text));
    if (!says) continue;
    parts.set(says, [
      ...(parts.get(says) ?? []),
      region ?? 'the rest of the page',
    ]);
  }
  return parts.size
    ? [...parts].map(([says, names]) => `${names.join(', ')}: ${says}`)
    : ['No word is different: nobody is told.'];
}

const linesOf = (text: string | null) => (text ? text.split('\n') : []);

/**
 * The lines that are new, each with the one before it, which often says what it
 * is about, as a heading does. `…` stands for the lines that are as usual. What
 * is gone is told where nothing new stands in its place.
 */
function whatIsNew(before: string[], after: string[]): string | undefined {
  const { fresh, lost } = compare(before, after);
  const gone = lost.length ? `this is gone: ${firstOf(lost)}` : undefined;
  if (!fresh.size) return gone && `nothing new, but ${gone}`;
  const shown = after.map((_, i) => fresh.has(i) || fresh.has(i + 1));
  const groups: string[] = [];
  let group: string[] = [];
  after.forEach((line, i) => {
    if (shown[i]) group.push(line);
    if (group.length && !shown[i + 1]) {
      groups.push(group.join(' / '));
      group = [];
    }
  });
  const start = shown[0] ? '' : '… ';
  const end = shown[after.length - 1] ? '' : ' …';
  const news = `"${start}${groups.join(' … ')}${end}"`;
  return gone ? `${news}, and ${gone}` : news;
}

/** The first lines: it is the usual content, which the test knows already. */
function firstOf(lines: string[], most = 3): string {
  const rest = lines.length - most;
  const more = rest > 1 ? `${rest} more lines` : 'one more line';
  return `"${lines.slice(0, most).join(' / ')}"${rest > 0 ? ` and ${more}` : ''}`;
}

/**
 * Which lines of `after` are new, by index, and which of `before` are lost with
 * nothing new in their place.
 */
function compare(
  before: string[],
  after: string[],
): { fresh: Set<number>; lost: string[] } {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < Math.min(before.length, after.length) - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  // common[i][j]: how many lines a from i and b from j have in common, in order.
  const common = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] =
        a[i] === b[j]
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const fresh = new Set<number>();
  const lost: string[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const [fromI, fromJ] = [i, j];
    while (
      (i < a.length || j < b.length) &&
      (i === a.length || j === b.length || a[i] !== b[j])
    ) {
      if (
        j === b.length ||
        (i < a.length && common[i + 1]![j]! >= common[i]![j + 1]!)
      ) {
        i++;
      } else j++;
    }
    const old = a.slice(fromI, i);
    const now = b.slice(fromJ, j);
    // The same words in other lines: something between them came or went.
    if (old.join(' ') !== now.join(' ')) {
      if (!now.length) lost.push(...old);
      now.forEach((_, n) => fresh.add(start + fromJ + n));
    }
    i++;
    j++;
  }
  return { fresh, lost };
}
