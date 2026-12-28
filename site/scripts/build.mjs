// Builds the whole site into dist/: the pages, and the three examples as they
// are in ../examples. `npm run build` is all that Vercel runs.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { finishExample, finishPages } from './finish.mjs';
import { fetchVideos } from './video.mjs';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

function run(folder, command, ...words) {
  console.log(`\n> ${command} ${words.join(' ')}`);
  const { status } = spawnSync(command, words, {
    cwd: at(folder),
    stdio: 'inherit',
  });
  if (status !== 0) process.exit(status ?? 1);
}

rmSync(at('../dist'), { recursive: true, force: true });
await fetchVideos();
run('..', 'npx', '--no', 'astro', 'build');

for (const name of ['storefront', 'design-system', 'signup']) {
  const folder = `../../examples/${name}`;
  // Its own packages, at the versions its own lockfile names.
  if (process.env.CI || !existsSync(at(`${folder}/node_modules`)))
    run(folder, 'npm', 'ci', '--include=dev', '--no-audit', '--no-fund');
  const out = at(`../dist/examples/${name}`);
  run(
    folder,
    'npm',
    'run',
    'build',
    '--',
    `--base=/examples/${name}/`,
    `--outDir=${out}`,
    '--emptyOutDir',
  );
  finishExample(name, out);
}
finishPages(at('../dist'));
