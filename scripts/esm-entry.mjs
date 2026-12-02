// Writes the ESM entry as a re-export of the CommonJS build, so both formats
// share one module instance (no dual-package hazard). Run after tsup.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const names = Object.keys(require('../dist/index.cjs')).sort();
if (names.length === 0) throw new Error('dist/index.cjs has no exports');

writeFileSync(
  new URL('../dist/index.js', import.meta.url),
  `'use client';\n// Re-exports the CommonJS build so ESM and CommonJS share one ChaosContext and ChaosError.\nexport { ${names.join(', ')} } from './index.cjs';\n`,
);
writeFileSync(
  new URL('../dist/index.d.ts', import.meta.url),
  `export * from './index.cjs';\n`,
);
console.log(`ESM entry re-exports ${names.join(', ')}`);
