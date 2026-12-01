#!/bin/sh
# Packs react-chaos, installs the tarball into a throwaway project outside the
# repo, and renders with it from both CommonJS and ESM.
# Usage: npm run build && sh scripts/pack-smoke.sh [react-version]
set -eu
REACT_VERSION="${1:-19}"
ROOT="$(pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

TARBALL="$(npm pack --silent --pack-destination "$WORK")"
echo "packed $TARBALL:"
tar -tzf "$WORK/$TARBALL" | sed 's/^/  /'

cd "$WORK"
npm init -y >/dev/null
npm install --silent --no-audit --no-fund "./$TARBALL" "react@$REACT_VERSION" "react-dom@$REACT_VERSION"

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

node check.cjs
node check.mjs
echo "react $(node -p "require('react/package.json').version"), react-chaos $(node -p "require('react-chaos/package.json').version")"
