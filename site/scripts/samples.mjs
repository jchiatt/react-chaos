// Runs every sample test the guides show, as a reader would after copying it.
// Most of them fail on purpose: what they print is kept in
// src/output/samples/, the guides show that copy, and it has to stay true.
// `node scripts/samples.mjs --update` writes the copies anew.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startVitest } from 'vitest/node';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const update = process.argv.includes('--update');
const loose = (text) =>
  text.replace(/\b\d+×\d+\b/g, 'N×N').replace(/chromium \d+/g, 'chromium N');

const vitest = await startVitest('test', [], {
  root: at('../samples'),
  watch: false,
  reporters: [{}],
  silent: true,
});
const wrong = vitest.state
  .getUnhandledErrors()
  .map((error) => `an error outside any test: ${error?.stack ?? error}`);
let count = 0;
for (const module of vitest.state.getTestModules()) {
  for (const error of module.errors())
    wrong.push(`${module.moduleId}: ${error.stack ?? error.message}`);
  for (const test of module.children.allTests()) {
    count++;
    const name = basename(module.moduleId).replace(/\.test\.tsx?$/, '');
    const file = at(`../src/output/samples/${name}.txt`);
    const shown = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const { state, errors = [] } = test.result();
    const said =
      state === 'passed'
        ? ''
        : errors[0].message.replace(/: expected false to be true.*$/s, '\n');
    // A sample called …-fixed is the answer to one that fails: it has to pass.
    if (update && said && !name.endsWith('-fixed')) writeFileSync(file, said);
    else if (loose(said) !== loose(shown))
      wrong.push(
        `${name} (${test.name}) should ${shown ? `print:\n${shown}` : 'pass'}\nbut it ${said ? `printed:\n${said}` : 'passed'}`,
      );
  }
}
await vitest.close();
if (!count) wrong.push('no sample ran');
if (wrong.length) {
  console.error(wrong.join('\n\n'));
  process.exit(1);
}
console.log(`${count} samples do what the guides say.`);
process.exit(0); // Vitest counts the ones that fail on purpose against us
