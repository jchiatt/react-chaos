import { defineConfig } from 'tsup';

// One implementation, in CommonJS. The ESM entry (dist/index.js) is a thin
// re-export of it, written by scripts/esm-entry.mjs, so an app that imports
// react-chaos and a library that requires it share one ChaosContext and one
// ChaosError class.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'],
  dts: true,
  clean: true,
  target: 'es2020',
  // Hooks and context need a client boundary in React Server Components apps.
  banner: { js: "'use client';" },
});
