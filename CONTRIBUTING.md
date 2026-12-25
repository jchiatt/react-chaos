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

| Command                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`             | Runs the tests once with Vitest (`npm run test:watch` to keep watching).                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:browser` | Runs the tests that need a real browser: the gallery in Chromium, form fuzz in Chromium and Firefox. Run `npx playwright install chromium firefox` once first; add `-- --project gallery` or `-- --project forms` for one of the two.                                                                                                                                                                                                                                                                                                       |
| `npm run typecheck`    | Type-checks the library, tests and demo with TypeScript.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run build`        | Builds `react-chaos` and its `experiment`, `gallery` and `forms` entries as CommonJS with type declarations into `dist/` with tsup, plus ESM entries that re-export the CommonJS builds. All of them share one internal `dist/context.cjs`, so every format and entry has the same instance.                                                                                                                                                                                                                                                |
| `npm run check:pack`   | Checks the package that would be published, with publint and are-the-types-wrong.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run smoke:pack`   | Packs the library, installs the tarball in a temporary project, renders with it from CommonJS, ESM and both at once (in Node and in an esbuild bundle), runs blast-radius sweeps from `react-chaos/experiment` over sites from the main entry across CommonJS and ESM, checks that a site outside a sweep costs one context read, and type-checks its declarations without `skipLibCheck`. Run `npm run build` first; pass `-- 18` to try React 18 and `@types/react` 18.0.0, or `-- 19 react-chaos@2.1.0` to try a version that is on npm. |
| `npm run demo`         | Starts the demo app in `demo/` with Vite.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `npm run demo:build`   | Builds the demo into `demo/dist` (this is what Netlify deploys).                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `npm run format`       | Formats everything with Prettier.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

CI runs all of these except `demo` and `format`, on Node 20, 22 and 24, and runs the tests again against React 18. It also tests and builds each example in [`examples/`](./examples), which have their own `package.json` and README. The website, [reactchaos.dev](https://reactchaos.dev), is in [`site/`](./site) and has its own too. Pull requests need a green CI run.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix: keep the seed when a provider re-renders`.

## Releasing

Every push to `master` runs [`publish.yml`](./.github/workflows/publish.yml). It publishes only when `package.json` has a version that npm does not have yet, so a release is a pull request that:

1. sets the new version: `npm version --no-git-tag-version 2.1.0`. Only plain versions are published, no prereleases;
1. adds a section for it at the top of [CHANGELOG.md](./CHANGELOG.md), under the heading `## 2.1.0`. Its text becomes the GitHub release.

Merge it, and the workflow:

1. stops if the changelog has no section for the version, before anything is published;
1. builds and packs the library, and runs the checks above on that package;
1. publishes that same file to npm;
1. installs the version from npm in an empty project and uses it;
1. creates the tag `v2.1.0` and the GitHub release.

There is no token: npm has to trust this workflow. That is set once by an owner of the package on npmjs.com, under the package's Settings, Trusted publishing: GitHub Actions, `jchiatt`, `react-chaos`, `publish.yml`, environment `npm`, with `npm publish` allowed. On GitHub, the environment `npm` lets only `master` deploy. Until npm trusts it, the publish job fails, and nothing is on npm or tagged. npm drops a new setting that has not published anything within two days.

If it stops half way, open the run under Actions and choose **Re-run failed jobs**. It does not publish twice: if the version is on npm already, it only makes the tag and the release that are missing. Starting **Publish** by hand on `master` does the same. A version that is on npm cannot be replaced, so if that version itself is broken, release the next one.
