import { defineConfig, type Options } from 'tsup';

type Plugin = NonNullable<Options['esbuildPlugins']>[number];

// Every entry requires dist/context.cjs instead of bundling its own copy, so
// react-chaos and react-chaos/experiment share one ChaosContext: a sweep
// started from the subpath sees the sites the main entry renders.
const shareContext: Plugin = {
  name: 'share-context',
  setup(build) {
    build.onResolve({ filter: /^\.\/context$/ }, () => ({
      path: './context.cjs',
      external: true,
    }));
  },
};

// One implementation, in CommonJS. The ESM entries (dist/index.js,
// dist/experiment.js, dist/gallery.js, dist/forms.js and dist/old-tab.js) are
// thin re-exports of it, written by scripts/esm-entry.mjs, so an app that imports react-chaos and a library that
// requires it share one ChaosContext and one ChaosError class.
export default defineConfig({
  entry: {
    index: 'src/index.ts',
    experiment: 'src/experiment.ts',
    gallery: 'src/gallery/index.ts',
    forms: 'src/forms.ts',
    'old-tab': 'src/old-tab.ts',
    context: 'src/context.ts',
  },
  format: ['cjs'],
  dts: {
    entry: {
      index: 'src/index.ts',
      experiment: 'src/experiment.ts',
      gallery: 'src/gallery/index.ts',
      forms: 'src/forms.ts',
      'old-tab': 'src/old-tab.ts',
    },
  },
  clean: true,
  target: 'es2020',
  esbuildPlugins: [shareContext],
  // Hooks and context need a client boundary in React Server Components apps.
  banner: { js: "'use client';" },
});
