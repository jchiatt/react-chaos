// The test of the guide on old tabs, run by Playwright as a reader runs it. It
// fails on purpose, and the guide shows what it prints.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { site, start, stop } from './serve';

beforeAll(start);
afterAll(stop);

test('the guide shows what its test prints', async () => {
  const said = await new Promise<string>((done) =>
    execFile(
      'npx',
      [
        ...['--no', 'playwright', 'test', '--reporter=json'],
        ...['--config', 'test/built/old-tab.config.ts'],
        // Nothing here needs the folder with traces of what failed.
        ...['--output', 'node_modules/.cache/old-tab'],
      ],
      { env: { ...process.env, SITE: site } },
      (_, stdout) => done(stdout),
    ),
  );
  const [result] = JSON.parse(said).suites[0].specs[0].tests[0].results;
  const text =
    String(result.errors[0]?.message)
      .replace(/\x1b\[\d+m/g, '')
      .replace(/^Error: /, '')
      .replace(/\n\nexpect\(received\)[\s\S]*$/, '') + '\n';
  const file = 'src/output/old-tab.txt';
  if (process.env.UPDATE_OUTPUTS) writeFileSync(file, text);
  const loose = (output: string) =>
    output.replace(/-[\w-]{8}\.js/g, '-HASH.js');
  expect(loose(text)).toBe(loose(readFileSync(file, 'utf8')));
});
