#!/bin/sh
# Packs react-chaos, installs the tarball into a throwaway project outside the
# repo, and renders with it from both CommonJS and ESM, from both at once (in
# Node and in a bundle), and type-checks the packed declarations.
# Usage: npm run build && sh scripts/pack-smoke.sh [react-version]
#        sh scripts/pack-smoke.sh react-version package
# The package is a tarball that is already packed, or react-chaos@<version> to
# install it from the registry.
set -eu
REACT_VERSION="${1:-19}"
PACKAGE="${2:-}"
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

[ -n "$PACKAGE" ] || PACKAGE="$WORK/$(npm pack --silent --pack-destination "$WORK")"
if [ -f "$PACKAGE" ]; then
  PACKAGE="$(realpath "$PACKAGE")"
  echo "$PACKAGE:"
  tar -tzf "$PACKAGE" | sed 's/^/  /'
fi
echo "installing $PACKAGE"

cd "$WORK"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund "$PACKAGE" "react@$REACT_VERSION" "react-dom@$REACT_VERSION" $TYPES

cat > check.cjs <<'JS'
const React = require('react');
const { renderToString } = require('react-dom/server');
const chaos = require('react-chaos');
const Hello = () => React.createElement('p', null, 'hello');
const Wrapped = chaos.withChaos(Hello);
console.log('cjs exports:', Object.keys(chaos).sort().join(', '));
console.log('cjs gallery exports:', Object.keys(require('react-chaos/gallery')).sort().join(', '));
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
const gallery = await import('react-chaos/gallery');
const cjsGallery = (await import('node:module')).createRequire(import.meta.url)('react-chaos/gallery');
if (gallery.runGallery !== cjsGallery.runGallery) throw new Error('ESM and CJS gallery differ');
const [button] = [gallery.defineCase(Hello, { base: { label: 'Save' }, text: ['label'] })];
console.log('esm gallery:', button.id, gallery.CONDITIONS.length, 'conditions');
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

# Blast-radius sweeps from react-chaos/experiment over sites rendered by the
# main entry, across formats: an ESM sweep over a site a CommonJS library
# renders, and a CommonJS sweep over a site an ESM module renders. Both must
# reach one ChaosContext. Mounts with react-dom/client in jsdom, borrowed from
# the repo.
cat > dom.cjs <<'JS'
const { JSDOM } = require(process.env.ROOT_JSDOM);
const { window } = new JSDOM('<!doctype html><body></body>');
globalThis.window = window;
globalThis.document = window.document;
// Node 21+ has a global navigator; react-dom reads it, so lend jsdom's to Node 20.
if (typeof navigator === 'undefined') globalThis.navigator = window.navigator;
console.error = () => {}; // React logs the error each boundary catches
const { Component, createElement } = require('react');
const { createRoot } = require('react-dom/client');
class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}
// A page region, and a fragile region with its own boundary around `site`.
exports.page = (SteadyState, site) => createElement('div', null,
  createElement(SteadyState, { id: 'page' }),
  createElement(Boundary, null, createElement(SteadyState, { id: 'fragile' }, site)));
exports.mount = (element) => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  root.render(element);
  return () => root.unmount();
};
exports.check = (label, report, formatBlastRadius) => {
  console.log(formatBlastRadius(report).split('\n').map((line) => `  ${line}`).join('\n'));
  if (!report.ok || report.sites.join() !== 'x' || report.rows[0].regions.fragile !== 'down' || report.rows[0].regions.page !== 'up') {
    throw new Error(`${label}: the sweep did not measure the site`);
  }
  console.log(`${label}: discovered and measured the site`);
};
JS

cat > experiment.mjs <<'JS'
import dom from './dom.cjs';
import lib from './lib.cjs';
import { SteadyState } from 'react-chaos';
import { formatBlastRadius, runBlastRadius } from 'react-chaos/experiment';
import { createElement } from 'react';
const report = await runBlastRadius(dom.page(SteadyState, createElement(lib.Fragile)), { mount: dom.mount });
dom.check('experiment (ESM sweep, CJS site)', report, formatBlastRadius);
JS

cat > site.mjs <<'JS'
import { createElement } from 'react';
import { Chaos, SteadyState } from 'react-chaos';
export const Fragile = () => createElement(Chaos, { id: 'x', probability: 1 }, 'survived');
export { SteadyState };
JS

cat > experiment.cjs <<'JS'
const dom = require('./dom.cjs');
const { createElement } = require('react');
const { formatBlastRadius, runBlastRadius } = require('react-chaos/experiment');
(async () => {
  const site = await import('./site.mjs');
  const report = await runBlastRadius(dom.page(site.SteadyState, createElement(site.Fragile)), { mount: dom.mount });
  dom.check('experiment (CJS sweep, ESM site)', report, formatBlastRadius);
})().catch((error) => { console.log(error); process.exit(1); });
JS

# Outside a sweep, a site costs what it did in 2.0: one context read, and no
# effects, memos, state or subscriptions.
cat > cost.cjs <<'JS'
const React = require('react');
const counts = {};
for (const name of ['useContext', 'useEffect', 'useLayoutEffect', 'useMemo', 'useState', 'useRef', 'useSyncExternalStore']) {
  const original = React[name];
  React[name] = (...args) => { counts[name] = (counts[name] ?? 0) + 1; return original(...args); };
}
const { renderToString } = require('react-dom/server');
const { Chaos, ChaosProvider, SteadyState, useChaos, withChaos } = require('react-chaos');
const Hooked = () => { useChaos({ id: 'h' }); return 'h'; };
const Wrapped = withChaos(() => 'w', { id: 'w' });
const cases = {
  '<Chaos> off': React.createElement(Chaos, { id: 'x' }, 'x'),
  '<Chaos> on, passing': React.createElement(ChaosProvider, { enabled: true, probability: 0 }, React.createElement(Chaos, { id: 'x' }, 'x')),
  'useChaos off': React.createElement(Hooked),
  'withChaos off': React.createElement(Wrapped),
  '<SteadyState>': React.createElement(SteadyState, { id: 'r' }, 'r'),
};
const providerCost = { useContext: 1, useMemo: 1 };
for (const [label, element] of Object.entries(cases)) {
  for (const key of Object.keys(counts)) delete counts[key];
  renderToString(element);
  if (label.includes('on,')) for (const [k, n] of Object.entries(providerCost)) counts[k] -= n;
  const used = Object.entries(counts).filter(([, n]) => n > 0);
  console.log(`cost ${label}:`, used.map(([k, n]) => `${k} ${n}`).join(', '));
  if (used.length !== 1 || counts.useContext !== 1) throw new Error(`${label} costs more than one context read`);
}
JS

# react-chaos/forms loads in Node from both formats (the Vitest config imports
# its browser commands there), shares nothing with React, and refuses to fuzz
# outside a browser.
cat > forms.mjs <<'JS'
import { formFuzzCommands, fuzzForm } from 'react-chaos/forms';
const cjs = (await import('node:module')).createRequire(import.meta.url)('react-chaos/forms');
if (cjs.fuzzForm !== fuzzForm) throw new Error('ESM and CJS forms differ');
console.log('forms commands:', Object.keys(formFuzzCommands).join(', '));
await fuzzForm({}).then(
  () => { throw new Error('fuzzForm ran outside a browser'); },
  (error) => console.log('forms in Node:', error.message),
);
JS

# react-chaos/old-tab runs in Node, in a Playwright test, and needs neither
# React nor a copy of Playwright of its own.
cat > old-tab.mjs <<'JS'
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { formatOldTab, runOldTab } = await import('react-chaos/old-tab');
const cjs = require('react-chaos/old-tab');
if (cjs.runOldTab !== runOldTab) throw new Error('ESM and CJS old-tab differ');
const foreign = Object.keys(require.cache).filter((file) => !file.includes('react-chaos'));
if (foreign.length) throw new Error(`old-tab loads ${foreign}`);
await runOldTab({}, { missing: [] }).then(
  () => { throw new Error('runOldTab took no answers at all'); },
  (error) => console.log('old-tab in Node:', error.message, typeof formatOldTab),
);
JS

node check.cjs
node check.mjs
node forms.mjs
node old-tab.mjs
node mixed.mjs node
node cost.cjs
ROOT_JSDOM="$ROOT/node_modules/jsdom" node experiment.mjs
ROOT_JSDOM="$ROOT/node_modules/jsdom" node experiment.cjs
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
import { ChaosError, ChaosProvider, shouldFail, type ChaosProviderProps } from 'react-chaos';
import { formatBlastRadius, runBlastRadius, type BlastRadiusReport } from 'react-chaos/experiment';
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
cat > gallery.mts <<'TS'
import { createElement } from 'react';
import { defineCase, formatGallery, fromStories, runGallery, type GalleryReport } from 'react-chaos/gallery';
const Label = (props: { label: string; src?: string }) => createElement('p', null, props.label);
const cases = [
  defineCase(Label, { base: { label: 'Save' }, text: ['label'], images: ['src'], width: undefined }),
  ...fromStories({ Primary: Object.assign(Label, { args: { label: 'Hi' } }) }),
];
export const report: Promise<GalleryReport> = runGallery(cases, { seed: 's', axe: undefined, onCell: (cell) => console.log(cell.status, cell.replay) });
export const printed: Promise<string> = report.then(formatGallery);
TS
cat > forms.mts <<'TS'
import { formatFormFuzz, fuzzForm, pageDriver, type FormFuzzReport, type StandardSchemaV1 } from 'react-chaos/forms';
declare const schema: StandardSchemaV1;
declare const form: HTMLFormElement;
export const fuzzed: Promise<FormFuzzReport> = fuzzForm({
  seed: 's',
  schema,
  form: () => form,
  driver: pageDriver(),
  valid: { email: 'ann@example.com' },
  sent: () => undefined,
  only: undefined,
  allow: { website: ['scheme-data'] },
});
export const printed: Promise<string> = fuzzed.then(formatFormFuzz);
TS
cat > old-tab.mts <<'TS'
import { formatOldTab, runOldTab, type OldTabPage, type OldTabReport } from 'react-chaos/old-tab';
interface Page extends OldTabPage { goto(url: string): Promise<null>; }
declare const browser: { newPage(): Promise<Page> };
declare const field: import('react-chaos/old-tab').OldTabLocator;
export const report: Promise<OldTabReport> = runOldTab(browser, {
  open: (page) => page.goto('/'),
  action: async () => {},
  ready: () => field,
  keep: () => [field],
  recover: undefined,
  missing: ['404'],
});
export const printed: Promise<string> = report.then(formatOldTab);
TS
cat > tsconfig.json <<'JSON'
{
  "files": ["types.tsx", "types.mts", "gallery.mts", "forms.mts", "old-tab.mts"],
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
