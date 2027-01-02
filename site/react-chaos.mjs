import { fileURLToPath } from 'node:url';

/** The site runs react-chaos from this repository's source, as the examples do. */
export const reactChaos = [
  ['experiment', 'experiment.ts'],
  ['gallery', 'gallery/index.ts'],
  ['forms', 'forms.ts'],
  ['old-tab', 'old-tab.ts'],
]
  .map(([entry, file]) => ({
    find: new RegExp(`^react-chaos/${entry}$`),
    replacement: fileURLToPath(new URL(`../src/${file}`, import.meta.url)),
  }))
  .concat({
    find: /^react-chaos$/,
    replacement: fileURLToPath(new URL('../src/index.ts', import.meta.url)),
  });
