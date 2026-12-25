# Contributing to react-chaos

We ❤️ contributions! The rules are few:

1. Don't be a jerk.
1. Search the issues before opening a new one. Ideas for where the library goes next are collected in [#67](https://github.com/jchiatt/react-chaos/issues/67).
1. Keep the library small. A change that adds a concept should say what it is for.

## Setup

You need Node.js 20.19 or newer, or 22.12 or newer on Node 22, which Vite, Rolldown and jsdom require. Node 24 LTS is recommended. Then, in the repository root:

```sh
npm install
```

## Commands

| Command              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`           | Runs the tests once with Vitest (`npm run test:watch` to keep watching).                                                                                                                                                                                                                                                                                                                                                                                                      |
| `npm run typecheck`  | Type-checks the library, tests and demo with TypeScript.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `npm run build`      | Builds `react-chaos` and `react-chaos/experiment` as CommonJS with type declarations into `dist/` with tsup, plus ESM entries that re-export the CommonJS builds. Both entries require one internal `dist/context.cjs`, so every format and entry shares one instance.                                                                                                                                                                                                        |
| `npm run check:pack` | Checks the package that would be published, with publint and are-the-types-wrong.                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run smoke:pack` | Packs the library, installs the tarball in a temporary project, renders with it from CommonJS, ESM and both at once (in Node and in an esbuild bundle), runs blast-radius sweeps from `react-chaos/experiment` over sites from the main entry across CommonJS and ESM, checks that a site outside a sweep costs one context read, and type-checks its declarations without `skipLibCheck`. Run `npm run build` first; pass `-- 18` to try React 18 and `@types/react` 18.0.0. |
| `npm run demo`       | Starts the demo app in `demo/` with Vite.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run demo:build` | Builds the demo into `demo/dist` (this is what Netlify deploys).                                                                                                                                                                                                                                                                                                                                                                                                              |
| `npm run format`     | Formats everything with Prettier.                                                                                                                                                                                                                                                                                                                                                                                                                                             |

CI runs all of these except `demo` and `format`, on Node 20, 22 and 24, and runs the tests again against React 18. It also tests and builds each example in [`examples/`](./examples), which have their own `package.json` and README. Pull requests need a green CI run.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix: keep the seed when a provider re-renders`.
