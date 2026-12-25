# Changelog

## 2.1.0

2.0 could break a component on purpose. 2.1 tells you what broke with it. It adds three tools, each with its own import, so your app's bundle does not carry them.

### Find out what one failure takes down

`runBlastRadius` from `react-chaos/experiment` fails every chaos site on the page in turn and checks which parts of the page survive. Mark the parts that matter with `<SteadyState id>`, and say what depends on what with `requires`. The report shows where a boundary is too wide (one crash took its neighbours with it) and where one is too narrow (the Pay button is still there after the card field has crashed). It runs in your existing tests with jsdom.

### Find layouts that break on real content

`runGallery` from `react-chaos/gallery` renders your components in a real browser with long German labels, right-to-left text, emoji, missing data, 500 rows, broken images and narrow columns. It finds cut-off text, overlaps, overflow, crashes and, with axe-core, accessibility problems. There are no screenshots to approve. `<Gallery>` shows the same checks live on a page, and `fromStories` reads your Storybook stories.

### Find forms that disagree with their schema

`fuzzForm` from `react-chaos/forms` types awkward input into your real form in Chromium and Firefox, from a list of about 85, then compares three answers: what the schema says, what the form shows and what it sends. It finds things like a tip of "1,5" that is sent as 15. It works with Zod, Valibot, ArkType and any other Standard Schema.

### Also new

- `<ChaosProvider enabled faults={['cart']}>` fails exactly the ids you name, and `readChaosFaultsFromLocation()` reads them from `?chaos-fault=cart`, so every row of a blast-radius report can be replayed from a link.
- `ChaosError` has `targeted`, which is true when the id was picked, by `faults` or by a blast-radius run, and not by the seed.
- The README explains how to use chaos with Next.js without breaking the build.

### Upgrading

`npm install --save-dev react-chaos@latest`. Nothing in your code has to change: everything 2.0 accepted works as it did.

## 2.0.0

The 2019 proof of concept, rebuilt for React 18 and 19. Failures are seeded, so any of them can be replayed, and chaos is off until you turn it on. The API is new: see [Migrating from 0.1 or 1.0](https://github.com/jchiatt/react-chaos#migrating-from-01-or-10) and the [full notes](https://github.com/jchiatt/react-chaos/releases/tag/v2.0.0).

Older versions are on [GitHub releases](https://github.com/jchiatt/react-chaos/releases).
