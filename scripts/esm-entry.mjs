// Writes each ESM entry as a re-export of its CommonJS build, so both formats
// share one module instance (no dual-package hazard). Run after tsup.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
for (const entry of ['index', 'experiment', 'gallery', 'forms', 'old-tab']) {
  const names = Object.keys(require(`../dist/${entry}.cjs`)).sort();
  if (names.length === 0) throw new Error(`dist/${entry}.cjs has no exports`);
  writeFileSync(
    new URL(`../dist/${entry}.js`, import.meta.url),
    `'use client';\n// Re-exports the CommonJS build so ESM and CommonJS share one ChaosContext and ChaosError.\nexport { ${names.join(', ')} } from './${entry}.cjs';\n`,
  );
  writeFileSync(
    new URL(`../dist/${entry}.d.ts`, import.meta.url),
    `export * from './${entry}.cjs';\n`,
  );
  console.log(`dist/${entry}.js re-exports ${names.join(', ')}`);
}
