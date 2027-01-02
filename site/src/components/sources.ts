const files = import.meta.glob<string>(
  [
    '../../samples/**/*.{ts,tsx}',
    '../../../examples/signup/src/afterDeploy.ts',
    '../output/**/*.txt',
  ],
  { query: '?raw', import: 'default', eager: true },
);

const read = (path: string) => {
  const text = files[path];
  if (text === undefined) throw new Error(`No file at ${path}`);
  return text.trimEnd();
};

/** A file of samples/ or examples/, or one `#region` of it, without its region marks. */
export function sample(file: string, region?: string): string {
  const lines = read(
    file.startsWith('examples/') ? `../../../${file}` : `../../samples/${file}`,
  ).split('\n');
  const mark = (kind: string) => {
    const at = lines.findIndex((line) => line.includes(`#${kind} ${region}`));
    if (at < 0) throw new Error(`No region "${region}" in ${file}`);
    return at;
  };
  const part = region
    ? lines.slice(mark('region') + 1, mark('endregion'))
    : lines;
  const plain = part.filter(
    (line) => !/^\s*(\/\/|\{\/\*) #(end)?region/.test(line),
  );
  const indents = plain
    .filter(Boolean)
    .map((line) => /^ */.exec(line)![0].length);
  const indent = Math.min(...indents);
  return plain.map((line) => line.slice(indent)).join('\n');
}

/** What a tool printed: a file of src/output/, whole or from `from` up to `to`. */
export function output(file: string, from?: string, to?: string): string {
  const text = read(`../output/${file}`);
  const start = from ? text.indexOf(from) : 0;
  const end = to ? text.indexOf(to, start + 1) : text.length;
  if (start < 0 || end < 0)
    throw new Error(`"${from}" to "${to}" not in ${file}`);
  return text.slice(start, end).trimEnd();
}
