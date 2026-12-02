#!/bin/sh
# Packs react-chaos, installs the tarball into a throwaway project outside the
# repo, and renders with it from both CommonJS and ESM, from both at once (in
# Node and in a bundle), and type-checks the packed declarations.
# Usage: npm run build && sh scripts/pack-smoke.sh [react-version]
set -eu
REACT_VERSION="${1:-19}"
# React 18 is checked against the oldest types it supports.
# Those depend on @types/scheduler@*, whose 0.23+ dropped 'scheduler/tracing',
# so pin the release they shipped with.
case "$REACT_VERSION" in
  18*) TYPES="@types/react@18.0.0 @types/scheduler@0.16" ;;
  *) TYPES="@types/react@$REACT_VERSION" ;;
esac
ROOT="$(pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

TARBALL="$(npm pack --silent --pack-destination "$WORK")"
echo "packed $TARBALL:"
tar -tzf "$WORK/$TARBALL" | sed 's/^/  /'

cd "$WORK"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund "./$TARBALL" "react@$REACT_VERSION" "react-dom@$REACT_VERSION" $TYPES

cat > check.cjs <<'JS'
const React = require('react');
const { renderToString } = require('react-dom/server');
const chaos = require('react-chaos');
const Hello = () => React.createElement('p', null, 'hello');
const Wrapped = chaos.withChaos(Hello);
console.log('cjs exports:', Object.keys(chaos).sort().join(', '));
console.log('cjs render:', renderToString(React.createElement(Wrapped)));
try {
  renderToString(
    React.createElement(chaos.ChaosProvider, { enabled: true, seed: 's' },
      React.createElement(chaos.Chaos, { id: 'x', probability: 1 }, 'never')));
  process.exit(1);
} catch (error) {
  if (!(error instanceof chaos.ChaosError)) throw error;
  console.log('cjs chaos:', error.name, error.id, error.seed, error.probability);
}
JS

cat > check.mjs <<'JS'
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { withChaos, shouldFail } from 'react-chaos';
const Hello = () => createElement('p', null, 'hello');
const Wrapped = withChaos(Hello);
console.log('esm render:', renderToString(createElement(Wrapped)), Wrapped.displayName);
console.log('esm shouldFail:', shouldFail({ seed: 's', id: 'x', probability: 0.5 }));
JS

# An ESM app whose provider wraps a component from a CommonJS library: both
# must reach one ChaosContext and one ChaosError (no dual-package hazard).
cat > lib.cjs <<'JS'
const { createElement } = require('react');
const { Chaos, ChaosError } = require('react-chaos');
exports.Fragile = () => createElement(Chaos, { id: 'x', probability: 1 }, 'survived');
exports.ChaosError = ChaosError;
JS

cat > mixed.mjs <<'JS'
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { ChaosProvider, ChaosError } from 'react-chaos';
import lib from './lib.cjs';
if (lib.ChaosError !== ChaosError) throw new Error('ESM and CJS ChaosError differ');
let html;
try {
  html = renderToString(
    createElement(ChaosProvider, { enabled: true, seed: 's' }, createElement(lib.Fragile)));
} catch (error) {
  if (!(error instanceof ChaosError && error instanceof lib.ChaosError)) throw error;
  console.log(`mixed ${process.argv[2]}: ESM provider reached CJS <Chaos>, one ChaosError`);
}
if (html !== undefined) throw new Error(`CJS <Chaos> ignored the ESM provider: ${html}`);
JS

# A blast-radius sweep from ESM over a site that a CommonJS library renders:
# both must reach one experiment, so the CJS site is discovered and its fault
# measured. Mounts with react-dom/client in jsdom, borrowed from the repo.
cat > experiment.mjs <<'JS'
import { createRequire } from 'node:module';
import { createElement } from 'react';
const require = createRequire(import.meta.url);
const { JSDOM } = require(process.env.ROOT_JSDOM);
const { window } = new JSDOM('<!doctype html><body></body>');
globalThis.window = window;
globalThis.document = window.document;
// Node 21+ has a global navigator; react-dom reads it, so lend jsdom's to Node 20.
if (typeof navigator === 'undefined') globalThis.navigator = window.navigator;
const { createRoot } = await import('react-dom/client');
const { SteadyState, formatBlastRadius, runBlastRadius } = await import('react-chaos');
const lib = (await import('./lib.cjs')).default;
class Boundary extends (await import('react')).Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}
const app = createElement('div', null,
  createElement(SteadyState, { id: 'page' }),
  createElement(Boundary, null,
    createElement(SteadyState, { id: 'fragile' }, createElement(lib.Fragile))));
console.error = () => {}; // React logs the error the boundary catches
const report = await runBlastRadius(app, {
  mount(element) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    root.render(element);
    return () => root.unmount();
  },
});
console.log(formatBlastRadius(report).split('\n').map((line) => `  ${line}`).join('\n'));
if (!report.ok || report.sites.join() !== 'x' || report.rows[0].regions.page !== 'up') {
  throw new Error('the ESM sweep did not measure the CJS site');
}
console.log('experiment: ESM runBlastRadius discovered and measured a CJS <Chaos> site');
JS

node check.cjs
node check.mjs
node mixed.mjs node
ROOT_JSDOM="$ROOT/node_modules/jsdom" node experiment.mjs
# A bundler resolves the ESM entry for `import` and the CJS one for `require`.
"$ROOT/node_modules/.bin/esbuild" mixed.mjs --bundle --platform=node --format=cjs \
  --log-level=warning --outfile=mixed.bundle.cjs
node mixed.bundle.cjs esbuild

# The packed declarations, without skipLibCheck, from CJS and ESM, with the
# strictest optional-property setting.
cat > types.tsx <<'TS'
import { Chaos, ChaosProvider, readChaosFaultsFromLocation, readChaosSeedFromLocation, SteadyState, withChaos } from 'react-chaos';
const seed = readChaosSeedFromLocation();
const faults = readChaosFaultsFromLocation();
const Card = withChaos((props: { title: string }) => <p>{props.title}</p>, { id: 'card' });
export const app = (
  <ChaosProvider enabled={seed !== undefined || faults !== undefined} seed={seed} faults={faults}>
    <SteadyState id="cart" requires={undefined}>
      <Chaos id="cart" probability={undefined}>
        <Card title="hi" />
      </Chaos>
    </SteadyState>
  </ChaosProvider>
);
TS
cat > types.mts <<'TS'
import { createElement, type ReactElement } from 'react';
import { ChaosError, ChaosProvider, formatBlastRadius, runBlastRadius, shouldFail, type BlastRadiusReport, type ChaosProviderProps } from 'react-chaos';
const props: ChaosProviderProps = { seed: undefined, enabled: shouldFail({ seed: 's', id: 'x', probability: 0.5 }) };
export const app: ReactElement = createElement(ChaosProvider, props);
export const error: Error = new ChaosError('boom', { seed: 's', id: 'x', probability: 1 });
export const report: Promise<BlastRadiusReport> = runBlastRadius(app, {
  mount: () => ({ unmount() {} }),
  faults: undefined,
  quietMs: undefined,
  onRow: (row) => console.log(row.outcome, row.replay),
});
export const text: Promise<string> = report.then(formatBlastRadius);
TS
cat > tsconfig.json <<'JSON'
{
  "files": ["types.tsx", "types.mts"],
  "compilerOptions": {
    "module": "nodenext",
    "jsx": "react-jsx",
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "skipLibCheck": false,
    "noEmit": true,
    "types": []
  }
}
JSON
"$ROOT/node_modules/.bin/tsc" -p tsconfig.json
echo "types: ok against @types/react $(node -p "require('@types/react/package.json').version")"
echo "react $(node -p "require('react/package.json').version"), react-chaos $(node -p "require('react-chaos/package.json').version")"
