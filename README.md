# 🔥🐒💥 React Chaos

Chaos engineering for your React apps.

React Chaos makes chosen components throw while they render, so you can see what your error boundaries really do before your users do. Each decision is seeded: the same seed breaks the same components every time, so any failure can be replayed, and a new seed rolls again. It is off unless you turn it on.

With the same idea, it also answers three questions your tests may not ask:

- **[What does one crash take down?](#measuring-the-blast-radius)** It fails each part in turn and shows which other parts of the page went with it.
- **[Which layouts break on real content?](#finding-layout-breakage-the-disaster-gallery)** It renders your components with long labels, right-to-left text, missing data and 500 rows, and finds what is cut off or overlaps.
- **[Where does a form disagree with its schema?](#fuzzing-forms)** It types awkward input into the real form and compares what the schema says, what the form shows and what it sends.

Demo: [reactchaos.dev](https://reactchaos.dev), a page you can break (the source of the 2.0 demo is in [`demo/`](https://github.com/jchiatt/react-chaos/tree/v2.1.0/demo)). Guides, with tests to copy: [reactchaos.dev/docs](https://reactchaos.dev/docs). Examples, live there and in [`examples/`](./examples).

## Install

```sh
npm install --save-dev react-chaos
```

React 18 or 19. Ships ESM, CommonJS and TypeScript types.

The blast radius, the Disaster Gallery and form fuzzing need react-chaos 2.1 or later; `npm ls react-chaos` shows what you have.

## Usage

Chaos does nothing until something turns it on. The usual switch is a provider at the top of your app:

```tsx
import { ChaosProvider } from 'react-chaos';

<ChaosProvider enabled seed="checkout-1">
  <App />
</ChaosProvider>;
```

Then mark what may fail in one of three ways. Each takes the same options.

**`withChaos(Component, options)`** wraps a component:

```tsx
import { withChaos } from 'react-chaos';

const ChaoticProfile = withChaos(Profile, { id: 'profile', level: 3 });
```

**`<Chaos>`** wraps any part of a tree:

```tsx
import { Chaos } from 'react-chaos';

<Chaos id="feed" probability={0.5}>
  <Feed />
</Chaos>;
```

**`useChaos(options)`** goes inside your own component and throws during its render:

```tsx
import { useChaos } from 'react-chaos';

function Cart() {
  useChaos({ id: 'cart', probability: 0.3 });
  return <CartItems />;
}
```

### Options

| Option        | Meaning                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `id`          | A stable name for the decision. Required for `<Chaos>` and `useChaos`. `withChaos` falls back to the component's name. |
| `probability` | Chance of failing, 0 to 1. Wins over `level`.                                                                          |
| `level`       | Chance of failing as 1 to 10, read as `level / 10`.                                                                    |
| `message`     | Message for the thrown error.                                                                                          |
| `enabled`     | `true` or `false` overrides the provider here. `withChaos(C, { enabled: false })` returns `C` itself.                  |

Without `probability` or `level`, a component uses the provider's `probability`, or 0.5.

Give every component an explicit `id` if chaos will run in a production build. Minifiers rename components, so a name like `Profile` becomes something like `fe`, which can change between builds and can clash with other components. A component with neither a name nor an `id` gets the id `anonymous`, shared with every other such component; once chaos is on, `withChaos` warns about it in development builds that define `process.env.NODE_ENV`.

### The thrown error

React Chaos throws a `ChaosError`, a subclass of `Error` that carries `seed`, `id` and `probability`. Your boundaries and error reporting can tell it apart from a real bug:

```tsx
import { ChaosError } from 'react-chaos';

if (error instanceof ChaosError) {
  console.info(
    `chaos in ${error.id}, replay with ?chaos=${encodeURIComponent(error.seed)}`,
  );
}
```

## Turning it on

`<ChaosProvider seed probability enabled>` sets the switch, the seed and a default probability for everything below it. Nested providers inherit what they do not set. Chaos is off unless `enabled` is `true` on a provider or on the component itself.

To let QA turn chaos on in a preview deploy without a rebuild, read the seed from the page:

```tsx
import { ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation();

<ChaosProvider enabled={seed !== undefined} seed={seed}>
  <App />
</ChaosProvider>;
```

`readChaosSeedFromLocation()` returns the value of `?chaos=<seed>` in the URL, or else `localStorage.chaos`, or `undefined`. Open `https://preview.example.com/?chaos=qa-1` to turn chaos on for one visit, or run `localStorage.setItem('chaos', 'qa-1')` in the console to keep it on across pages. `localStorage.removeItem('chaos')` turns it off again. An empty value is still a seed: `?chaos=` turns chaos on with the seed `''`.

Only call it where you are happy for anyone with the link to turn chaos on, such as preview or staging builds. The library never reads the URL by itself.

### With server rendering (Next.js)

React's error boundaries do not run on the server, so nothing catches a failure there: with `enabled` always on in a Next.js layout, the first component that fails stops `next build` with its `ChaosError`. Turn chaos on from the URL instead, in a client file:

```tsx
// app/chaos.tsx
'use client';

import type { ReactNode } from 'react';
import { ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation(); // undefined on the server

export function ChaosSwitch({ children }: { children: ReactNode }) {
  return (
    <ChaosProvider enabled={seed !== undefined} seed={seed}>
      {children}
    </ChaosProvider>
  );
}
```

Wrap the page with it in `app/layout.tsx`: `<body><ChaosSwitch>{children}</ChaosSwitch></body>`. The build and the server then always render the page without chaos. In the browser, `/` stays as it is, and `/?chaos=qa-1` breaks its components as the page loads, so your boundaries show their fallbacks. The address is read once, when the page loads: following a link inside the app turns chaos neither on nor off, so open the address or reload. This was checked with Next.js 16.5 and the App Router, in `next dev` and in a production build.

## Seeds and replay

Whether a component fails is a pure function of the seed, its `id` and the probability:

```ts
import { shouldFail } from 'react-chaos';

shouldFail({ seed: 'qa-1', id: 'cart', probability: 0.3 }); // the same answer every time
```

A probability outside 0 to 1, or `NaN`, throws a `RangeError`, from `shouldFail` and from the components alike.

- **The same seed replays the same failures,** on every render, every reload and every machine. The error's message and its `seed` field tell you which seed to replay.
- **A new seed rolls again.**
- **Re-renders do not roll again.** A component that rendered fine will not break because some unrelated state changed.
- **React's retries agree with the first render.** When a component throws, React renders it again before it shows a fallback, and StrictMode renders twice in development. 0.1 flipped a fresh coin on every render, so a lone component at level 5 showed its fallback about 24% of the time instead of 50% (about 56% under StrictMode). With a seed every render gets the same answer, and the share that fails is the probability you asked for.

Without a seed, React Chaos picks one at random per page load, so reloading rolls again. If you render on the server, pass a `seed` so the server and the browser agree, and see [With server rendering](#with-server-rendering-nextjs): a component that fails there is not caught.

All instances of a component share one decision, so if `Card` fails, every `Card` fails, much as a real bug in `Card` would. To vary it per instance, give each one its own id: `<Chaos id={`card-${item.id}`}>`. React's `useId` is not used for this. Its values depend on where a component sits in the tree, so they would change when unrelated code changed and could not be replayed across builds.

## Using this with error boundaries

React Chaos only shows you where your boundaries are. Where they should go is the question Brandon Dail asked in [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react) ([2019 copy](https://web.archive.org/web/20191210213213/https://aweary.dev/fault-tolerance-react/)), the post this library came from:

> If this component crashes, should its siblings also crash?

One boundary at the top of the app is too few: one broken widget blanks the whole page. A boundary around every component is too many, because half-broken UI is full-broken UX. His example is a checkout form whose card input crashed while the Pay button stayed on screen. The right boundaries sit around features: the parts that should live or die together.

A way to use React Chaos for this:

1. Pick a page and write down which parts should survive when another part fails. For example: if recommendations fail, checkout must still work, and the card input and the Pay button fail together.
2. Wrap each part with `<Chaos id="…">` and turn chaos on with a seed.
3. Try seeds until each part has failed at least once, and check every failure against your list. Each wrong answer is a boundary to add, move or remove.
4. Keep the seed of any surprise. `?chaos=<seed>` replays it exactly while you fix it.

Or let `runBlastRadius` try every part for you; see [Measuring the blast radius](#measuring-the-blast-radius).

React Chaos does not ship its own boundary. Use [`react-error-boundary`](https://github.com/bvaughn/react-error-boundary): it is small and well maintained, works with hooks, and its `resetKeys` let a boundary recover when something changes, such as the seed.

```tsx
import { ErrorBoundary } from 'react-error-boundary';
import { Chaos, ChaosProvider } from 'react-chaos';

<ChaosProvider enabled={seed !== undefined} seed={seed}>
  <Header />
  <ErrorBoundary
    fallback={<p>Recommendations are unavailable.</p>}
    resetKeys={[seed]}
  >
    <Chaos id="recommendations">
      <Recommendations />
    </Chaos>
  </ErrorBoundary>
  <ErrorBoundary
    fallback={<p>Checkout failed. Your card was not charged.</p>}
    resetKeys={[seed]}
  >
    <Chaos id="checkout">
      <CardInput />
      <PayButton />
    </Chaos>
  </ErrorBoundary>
</ChaosProvider>;
```

## Measuring the blast radius

Trying seeds by hand answers Dail's question one guess at a time. `runBlastRadius` answers it for every chaos site at once, the way a chaos experiment should: define steady state, inject one fault, measure what broke, compare with the hypothesis, and repeat for every fault.

Mark the parts of the page that matter to users with `<SteadyState id>`, next to the chaos sites you already have. A region belongs inside the boundary that should take it down:

```tsx
import { Chaos, SteadyState } from 'react-chaos';

<ErrorBoundary fallback={<p>Header unavailable.</p>}>
  <SteadyState id="header">
    <Chaos id="header">
      <Header />
    </Chaos>
  </SteadyState>
</ErrorBoundary>
<ErrorBoundary fallback={<p>No recommendations right now.</p>}>
  <SteadyState id="recommendations">
    <Chaos id="recommendations">
      <Recommendations />
    </Chaos>
  </SteadyState>
</ErrorBoundary>
<SteadyState id="checkout">
  <ErrorBoundary fallback={<p>Checkout failed. Your card was not charged.</p>}>
    <SteadyState id="card">
      <Chaos id="card-input">
        <CardInput />
      </Chaos>
    </SteadyState>
    <SteadyState id="pay" requires={['card']}>
      <PayButton />
    </SteadyState>
  </ErrorBoundary>
</SteadyState>;
```

Then sweep it, in a test or anywhere you can mount React. The runner lives in `react-chaos/experiment`, so it stays out of your app's bundle; it shares one instance with `react-chaos`, whether either is loaded as ESM or CommonJS.

```tsx
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { formatBlastRadius, runBlastRadius } from 'react-chaos/experiment';

test('every fault is contained', async () => {
  const report = await runBlastRadius(<Shop />, {
    mount: (element) => render(element),
  });
  expect(report.ok, formatBlastRadius(report)).toBe(true);
});
```

Outside a sweep, `<SteadyState>` renders its children and nothing else, and a chaos site costs what it did in 2.0: one context read.

### How a sweep runs

1. **Discover.** Mount the app with every chaos site on and no fault, wait for it to settle, and collect every site and region on screen. Nobody keeps a list.
2. **For each fault,** mount the app afresh and wait for it to settle: that is the steady state. Then inject the fault: every instance of that site on screen re-renders and throws a `ChaosError` with `targeted: true`. Wait for the app to settle again, record which regions are still up, and unmount.

The app has settled when, for `quietMs`, no site or region has mounted or unmounted and no fault has been thrown. Sites and regions report from effects, so only what React committed counts, and StrictMode's double render and React's retries do not change the result.

### The rules

These are the whole contract.

- **Reached.** The sweep injects a fault only when a site with its id is on screen; otherwise the row is `unreached`, even if the site mounts later. An injected fault counts only with committed evidence: an instance of its site that was on screen threw it and a commit then removed that instance, as a boundary does when it swaps in its fallback, or the injected error itself (a `ChaosError` with `targeted: true` and the fault's id) escaped every boundary. A throw in render work React threw away, such as a transition it abandoned, proves nothing. A fault without evidence is `unreached`.
- **Down.** A region is down when it was on screen before the fault and has unmounted after it. Region ids are unique on screen, and a region keeps the scope and `requires` it had before the fault: changing them later is not unmounting.
- **Allowed.** A region may go down when it has the fault's id, holds an instance of the site that threw, or sits inside the fault's site; and, from there, when a region it sits inside or `requires` went down as allowed. Nothing else gives permission: an unrelated region that went down never excuses another.
- **Spread.** Any other region that went down. Each loss is reported once, at its source: a lost region that sits inside, or requires, another lost region is not reported separately, unless the two lead back to each other.
- **Half-alive.** A region that stayed up while a region it `requires` went down: Dail's half-working checkout, whose Pay button stayed on screen after the card input crashed. A boundary is too low.
- **Escaped.** No boundary in the app caught the injected error, so the whole app went down. That fails on its own, whatever the regions did. Any other error that escapes while a fault is failing is a problem with the experiment, and that row is not judged.

Each row's `outcome` is `contained` (reached, no violation), `violated`, `escaped` or `unreached`. The report is `ok` only when every row is `contained` and the experiment had no problems.

### The report

`runBlastRadius(app, options)` resolves to plain data you can log, save or diff:

```ts
{
  ok: false,                       // no problems, every fault contained
  sites: ['header', 'recommendations', 'card-input'],
  regions: [{ id: 'checkout', requires: [] }, { id: 'pay', requires: ['card'] }, …],
  problems: [],                    // e.g. the app crashed with no faults injected
  rows: [{
    fault: 'card-input',
    outcome: 'violated',           // or 'contained', 'escaped', 'unreached'
    regions: { checkout: 'up', card: 'down', pay: 'up', … },
    violations: [{ fault: 'card-input', region: 'pay', kind: 'half-alive', message: '…' }],
    replay: '?chaos-fault=card-input',
  }, …],
  violations: [/* every row's, in order */],
  summary: { faults: 3, contained: 2, violated: 1, escaped: 0, unreached: 0 },
}
```

`formatBlastRadius(report)` prints it as a table for CI logs. Had the card input above a boundary of its own, leaving the Pay button outside it, the table would read:

```text
Blast radius: 2 of 3 faults contained, 1 violated, 0 escaped, 0 unreached. NOT OK

fault \ region   header  recommendations  checkout  card  pay
header           ○       ●                ●         ●     ●    ✓ contained
recommendations  ●       ○                ●         ●     ●    ✓ contained
card-input       ●       ●                ●         ○     ✗    ✗ violated

● up   ○ down, allowed   ✗ hypothesis broken   · not reached

Violations:
  ✗ card-input → pay (half-alive): "pay" stayed up while "card", which it requires, was down.
    replay: ?chaos-fault=card-input
```

An `unreached` row proves nothing, so it is never counted as contained and the report is not `ok`. Sites that render only after a click are not discovered; list them in `faults` and the report shows whether they were reached. Listing the sites you expect also catches one that quietly stopped rendering. A sweep that finds no sites or no regions, a region id on screen more than once, an app that is still changing at `timeoutMs`, a region that was up in discovery but not before a fault, or an unrelated error escaping while a fault is failing, is a problem, not a pass.

| Option      | Meaning                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `mount`     | Required. Mounts an element and returns an unmount function or an object with `unmount()`, such as React Testing Library's result. |
| `faults`    | Fault ids to inject besides the discovered sites.                                                                                  |
| `quietMs`   | How long nothing may change before the app counts as settled. Default 50.                                                          |
| `timeoutMs` | The longest one wait for the app to settle may take. Default 2000.                                                                 |
| `settle`    | Your own wait, instead of `quietMs`. It runs after discovery's mount, before each fault, and after each fault it injects.          |
| `onRow`     | Called with each row as it finishes, for progress.                                                                                 |

In a browser, give each mount its own `createRoot` in a container attached to the page but out of sight. The [storefront example](./examples/storefront) runs the sweep live in its Chaos Lab panel, in an off-screen, `inert` host, and again headless in Vitest.

### Replaying one fault

`<ChaosProvider enabled faults={['card-input']}>` fails exactly those ids and nothing else, whatever their probability, so one fault can be replayed deterministically. `[]` fails nothing. Each row's `replay` is a query string, and `readChaosFaultsFromLocation()` reads it back:

```tsx
import {
  ChaosProvider,
  readChaosFaultsFromLocation,
  readChaosSeedFromLocation,
} from 'react-chaos';

const seed = readChaosSeedFromLocation();
const faults = readChaosFaultsFromLocation(); // ?chaos-fault=card-input

<ChaosProvider
  enabled={seed !== undefined || faults !== undefined}
  seed={seed}
  faults={faults}
>
  <App />
</ChaosProvider>;
```

A targeted `ChaosError` has `targeted: true`. A replay fails the site from its first render, while the sweep breaks it once the page is on screen; boundaries catch both the same way.

### Limits

- Pass the app to `runBlastRadius` with or without your own `ChaosProvider`: the sweep turns every site on and decides which one fails, whatever the providers inside say. A site with its own `enabled={false}` stays off and is not discovered.
- `useChaos` cannot see what its component renders, so a region inside a component that calls `useChaos` looks like it sits outside that site. Give the region the site's id, or use `<Chaos>` or `withChaos`, which do tell the regions below them.
- Only render errors are injected, the kind error boundaries catch. Event handlers, effects and async code are not.
- The fault lands as an urgent update on what is on screen. A site that mounts only later is not reached. Under a test runner that sets `IS_REACT_ACT_ENVIRONMENT`, the injection runs inside React's `act`; do not wrap the whole sweep in `act`, which holds back the effects the sweep waits for. When the fallback that catches it suspends inside a Suspense boundary already on screen, React hides the old content instead of removing it, so the row is `unreached`.
- Suspense works when the sweep waits long enough. React keeps a fallback on screen for up to 300 ms in React 19 (500 ms in 18) after it appears, so an app that suspends needs `quietMs` of about 400 (600 for React 18), or its own `settle`.
- The default wait uses real timers; with fake timers, pass `settle`.
- Site ids may repeat: every instance of a site shares one decision and fails together. Region ids may not: give each region on screen its own id, such as `` `item-${id}` ``.

## Finding layout breakage: the Disaster Gallery

Error boundaries are one way a component library fails. The other is quieter: a button that cuts off its German label, an ellipsis that hides a name for good, a table that pokes out of its column on a phone, an avatar that shows the browser's broken-image box. Visual-regression tools only flag a _change_ against a screenshot someone approved, so a button that has clipped since the day it shipped is the baseline. `react-chaos/gallery` renders each component under hostile conditions in a real browser and finds breakage that needs no baseline: text cut off is broken on sight.

Name each component's normal props, and which of them hold text, images or rows:

```tsx
// gallery.cases.tsx
import { defineCase, fromStories } from 'react-chaos/gallery';
import { composeStories } from '@storybook/react';
import * as cardStories from './Card.stories';

export const cases = [
  defineCase(Button, { base: { children: 'Save draft' }, text: ['children'] }),
  defineCase(Avatar, {
    base: { name: 'Ann Lee', src: '/ann.png' },
    text: ['name'],
    images: ['src'],
  }),
  defineCase(MembersTable, {
    base: { caption: 'Members', rows },
    text: ['caption'],
    data: ['rows'], // [], fields null, 500 rows; one sample row is enough
    width: 520,
  }),
  // Storybook: string args that read like text become text slots, arrays
  // become data, image URLs become images, unless parameters.chaos.gallery says otherwise.
  ...fromStories(composeStories(cardStories)),
];
```

Then run it headless in CI, in a real browser engine (here Vitest browser mode with Playwright's Chromium; jsdom has no layout, and the gallery says so instead of passing):

```tsx
import axe from 'axe-core'; // optional
import { expect, test } from 'vitest';
import { formatGallery, runGallery } from 'react-chaos/gallery';
import { cases } from './gallery.cases';

test('the design system survives hostile content', async () => {
  const report = await runGallery(cases, { seed: 'kiln-ui', axe });
  expect(report.ok, formatGallery(report)).toBe(true);
}, 120_000); // 2 minutes
```

The last line gives the test two minutes, because Vitest stops a browser test after 15 seconds, and then you see "Test timed out" instead of the report. Expect about a second per component.

Or put `<Gallery cases={cases} axe={axe} />` on a dev page: the same checks, one cell at a time, every component live in a grid with what broke outlined in red. Click a cell to replay it alone; its replay link (`?gallery-seed=kiln-ui&gallery-case=toast&gallery-condition=long-text`) reopens it. The [design-system example](./examples/design-system) plants one bug in each of seven components; this is its CI output:

```text
Disaster gallery, seed "kiln-ui": 7 cases × 12 conditions. 41 clean, 26 broken, 0 unreached, 17 n/a. 20 findings. NOT OK

case \ condition  base  long-text  unbreakable  pseudo  emoji  rtl  empty  null-data  huge-data  img-404  narrow  font-200
button            ✓     ✗1         ✗1           ✓       ✓      ✓    —      —          —          —        ✗1      ✗1
badge             ✗1    ✗          ✗            ✗       ✗      ✓    ✓      —          —          —        ✗       ✗
avatar            ✓     ✓          ✓            ✓       ✓      ✓    ✗1     —          —          ✗1       ✓       ✓
user-card         ✓     ✗1         ✗1           ✓       ✓      ✓    ✓      —          —          —        ✗1      ✗1
toast             ✓     ✗1         ✗1           ✗1      ✗1     ✓    ✓      —          —          —        ✓       ✓
breadcrumbs       ✓     ✓          ✓            ✓       ✓      ✓    ✗1     ✓          ✓          —        ✓       ✓
members-table     ✓     ✗1         ✗1           ✓       ✓      ✓    ✓      ✓          ✓          —        ✗1      ✗1

✓ clean  ✗ broken (count new to this column)  ? unreached, proves nothing  — not applicable

✗ button × long-text: clipped button.kiln-button.kiln-button--primary: text needs 432×40, has 128×40
    children = "Enregistrer les modifications et revenir au tableau de bord"
    replay ?gallery-seed=kiln-ui&gallery-case=button&gallery-condition=long-text
✗ user-card × narrow: truncated div.kiln-usercard__name: “Ann Lee” is cut short, and no title, aria-label or description has the full text
    name = "Ann Lee", email = "ann@kiln.example", role = "Admin"
    replay ?gallery-seed=kiln-ui&gallery-case=user-card&gallery-condition=narrow
✗ toast × pseudo: overlap button.kiln-toast__action: “[ŬŬƞḓǿǿ]” is drawn over “[Ḿǿǿṽḗḗḓ “Ŧīīḓȧȧŀ Ḿŭŭɠ” ŧǿǿ…”
    message = "[Ḿǿǿṽḗḗḓ “Ŧīīḓȧȧŀ Ḿŭŭɠ” ŧǿǿ ẏǿǿŭŭř ƀȧȧɠ.]", action = "[ŬŬƞḓǿǿ]"
    replay ?gallery-seed=kiln-ui&gallery-case=toast&gallery-condition=pseudo
✗ breadcrumbs × empty: crash :scope: rendering threw: TypeError: Cannot read properties of undefined (reading 'label')
    items = "0 rows"
    replay ?gallery-seed=kiln-ui&gallery-case=breadcrumbs&gallery-condition=empty
…
```

The badge's contrast bug breaks its `base` cell, so every other column marks it "as in base" and it counts once. The fixed version of the same seven components reports 67 clean cells and 0 findings.

### Conditions

| Condition     | What the cell gets                                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`        | The case's own props. Breakage here is a bug before any chaos, and the other columns are compared with it.                                                                                          |
| `long-text`   | Each text slot at least 3× longer, from real strings: German, Finnish, Portuguese and French UI labels, a 47-character name, a payment error.                                                       |
| `unbreakable` | A 60-letter compound word, a long email or a hash: nowhere to break a line.                                                                                                                         |
| `pseudo`      | Pseudo-localized: `Save draft` → `[Şȧȧṽḗḗ ḓřȧȧƒŧ]`, about 40% longer.                                                                                                                               |
| `emoji`       | ZWJ families, skin tones and flags around the text.                                                                                                                                                 |
| `rtl`         | Arabic or Hebrew text, some mixed with Latin, in a `dir="rtl"` container.                                                                                                                           |
| `empty`       | `''` for text, `[]` for rows, no image.                                                                                                                                                             |
| `null-data`   | Each field `null` in every other row that has a value for it, or in the only one that does; ids are kept. A single sample row keeps its ids and nothing else.                                       |
| `huge-data`   | 500 rows (ids kept unique).                                                                                                                                                                         |
| `img-404`     | Every image slot points at an image that fails to decode: no network, no timing.                                                                                                                    |
| `narrow`      | The container at half its width, at most 320 px.                                                                                                                                                    |
| `font-200`    | The container's font size doubled. Each piece of text is compared with the base cell; text sized in `px` or `rem` cannot grow this way, so such a cell is `unreached`, naming the text, not a pass. |

Text conditions also reach the string fields of rows (not ids or URLs, which stay valid; only ids are made unique in `huge-data`). A condition that changes nothing for a case (an image condition with no image slot, a text condition over rows of numbers, `null-data` over rows that hold only ids) is `n/a`. If a component shows only some of its rows, give it one sample row, or a field may be `null` only in a row it never shows. The seed picks which long string, unbreakable token and emoji each slot gets, so the same seed gives the same inputs and, in the same browser and fonts, the same layout findings; a new seed rolls new content.

### What counts as broken

| Kind                | Finds                                                                                                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clipped`           | An `overflow: hidden` or `clip` element whose content overflows it and cuts off **text**. Clipped decoration (a cropped photo) is fine.                                                                                                  |
| `truncated`         | An ellipsis or line clamp that actually cuts text, or text cut in JavaScript ("Maximiliana Wolf…"), with no `title`, `aria-label` or referenced description holding the full text.                                                       |
| `overflow`          | Text spilling out of the painted box (background, border, shadow) it sits in.                                                                                                                                                            |
| `escapes-container` | In-flow content poking out of the container's sides. Positioned elements and anything in a scroll container are skipped.                                                                                                                 |
| `overlap`           | Text drawn over other text (HTML or SVG), after clipping, so an ellipsized name beside a badge is not an overlap. An opaque tooltip, dialog, menu or popover over the page is meant to cover it; text colliding inside one still counts. |
| `broken-image`      | An `<img>` that failed or has no source and is still shown, with nothing in its place. Hidden, removed or `alt=""` over initials is a fallback.                                                                                          |
| `crash`             | Rendering threw. The cell shows the error; the rest of the gallery still runs.                                                                                                                                                           |
| `console-error`     | `console.error` while the cell mounted (its first, synchronous render and effects), such as React's duplicate-key warning under `huge-data`. Later calls, from timers or other cells, go to the real console.                            |
| `axe`               | axe-core violations inside the cell, when you pass `axe`. WCAG 2.x A and AA rules only, by default.                                                                                                                                      |

Visually hidden elements are skipped, and `data-chaos-allow="clipped"` (or any kinds, space-separated, or none for all) opts an element and its subtree out. Findings get a 1 px allowance for rounding, and vertical clipping needs a quarter of a line, so a tight line height is not a finding.

A slot whose value never reached the screen (not as rendered text, nor as `title`, `aria-label`, `alt`, `placeholder` or a form value of a rendered element; hidden elements do not count, and an image counts only if the browser actually used its URL, not a `srcset` alternative) makes its cell `unreached`. So does a cell that has not settled by `timeoutMs` (a webfont or image still loading, the DOM still changing): what it measured may not be the final layout. Like an unreached fault in the blast radius, it proves nothing, so the report is not `ok`. That catches a case whose slots are misnamed, and a component that quietly ignores a prop.

| Option       | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| `seed`       | Default `'react-chaos'`.                                                                  |
| `conditions` | Which conditions to run, in order. Default all; `base` always runs first.                 |
| `axe`        | `import axe from 'axe-core'` to add accessibility findings. axe-core is not a dependency. |
| `axeOptions` | Options for `axe.run`, replacing the WCAG-only default.                                   |
| `wrap`       | `(node, cell) => node` wrapped in your providers or theme.                                |
| `container`  | Where cells mount, one at a time. Default a new element at the end of `document.body`.    |
| `quietMs`    | How long nothing may change before a cell counts as settled. Default 50.                  |
| `timeoutMs`  | The longest a cell may take to settle (fonts, images, effects). Default 2000.             |
| `onCell`     | Called with each cell as it finishes.                                                     |

`defineCase` also takes `id`, `name`, `width` (default 320) and `skip` (conditions that make no sense for the case). The report is plain data: `cells` (status, findings with a selector, a box relative to the cell, a detail and a replay link, the values used, any crash's stack), `findings` (those not already in `base`), `problems` and a `summary`.

### Limits

- It needs a real layout engine. Run it in Vitest browser mode, Playwright or a dev page; `react-dom` is a peer dependency of this entry only.
- Text widths depend on fonts. Bundle a webfont with your components (the example uses Inter) and run CI in one browser build, or findings near a threshold can differ between machines.
- `font-200` approximates text zoom by doubling the container's font size, so only `em` and `%` sizes grow.
- Emulated forced colors, slow images and layout shift are not in this version: they need a browser-level hook a page cannot reach.
- React warns once per component per page (a missing `key`, for one), so a second run in the same page can miss a `console-error` the first found. For an authoritative run use a fresh page: Vitest runs each test file in its own.
- The live gallery measures each cell in place, so the page around it must not clip or cover it while it runs.

## Fuzzing forms

A form makes three promises about every value: the schema accepts it or refuses it, the form shows the same answer, and what it submits is what the schema parsed. They break in quiet ways. A browser rewrites input before your schema sees it, and the defaults of schemas and inputs disagree with each other. Stock Zod 4.6.7 in real Chromium and Firefox, with no app code at all:

| A person enters                      | The browser holds                        | `z.*` on what it holds                              | What ships                                                                                      |
| ------------------------------------ | ---------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `1,5` in `<input type="number">`     | Chromium `"15"`, Firefox `""`            | `z.coerce.number()`: 15, or 0                       | A tip of 1.5 is sent as 15, or as 0                                                             |
| nothing in `<input type="number">`   | `""`                                     | `z.coerce.number()`: 0                              | A required amount silently becomes 0                                                            |
| `Ann👨‍👩‍👧‍👦` entered into `maxlength="6"` | `"Ann👨‍"`, the family emoji cut in half | `z.string().max(40)`: ok                            | A broken character is saved                                                                     |
| a zero-width space                   | `"​"`                                    | `z.string().trim().min(1)`: ok, `.trim()` leaves it | A "required" name that is blank                                                                 |
| `javascript:alert(1)`                | unchanged                                | `z.url()`: ok                                       | A stored link that runs script wherever it is rendered unguarded (React 19 blocks it in `href`) |

`fuzzForm` finds these without being told where to look. In a real browser it types a seeded corpus of hostile input (about 85 entries: blanks, emoji, bidi controls, homoglyphs, length boundaries read from the schema, number and date formats, URL schemes, email shapes) into the real inputs, one field at a time, and compares the three verdicts. It reads any [Standard Schema](https://standardschema.dev): Zod, Valibot or ArkType. It adds no dependencies to your app; only tests import it.

It runs in [Vitest Browser Mode](https://vitest.dev/guide/browser/) with the Playwright provider. Register its browser commands in your Vitest config:

```ts
// vitest.config.ts
import { playwright } from '@vitest/browser-playwright';
import { formFuzzCommands } from 'react-chaos/forms';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }, { browser: 'firefox' }],
      commands: formFuzzCommands,
    },
  },
});
```

Then fuzz the form against its schema:

```tsx
// signup.fuzz.test.tsx
import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { formatFormFuzz, fuzzForm, vitestDriver } from 'react-chaos/forms';

test('the signup form agrees with its schema', async () => {
  const sent: unknown[] = [];
  let key = 0;
  const screen = await render(
    <SignupForm key={key} onSubmit={(v) => sent.push(v)} />,
  );
  const report = await fuzzForm({
    seed: 'signup',
    schema: signupSchema, // any Standard Schema object schema
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    valid: { name: 'Ann Lee', email: 'ann@example.com', website: '', tip: '2' },
    sent: () => sent.at(-1), // what the form really submitted
    reset: () =>
      screen.rerender(
        <SignupForm key={++key} onSubmit={(v) => sent.push(v)} />,
      ),
  });
  expect(report.ok, formatFormFuzz(report)).toBe(true);
}, 120_000); // 2 minutes
```

The last line gives the test two minutes, because Vitest stops a browser test after 15 seconds, and then you see "Test timed out" instead of the report. Expect about 5 seconds per field in each browser.

On the [signup example](./examples/signup) with its four planted bugs, in Chromium 159 (abridged):

```text
fuzzForm kiln-club · chromium 159 · playwright driver · 83 cases · 54 passed · 29 findings from 7 causes · NOT OK

✗ tip: the number input rewrites what it cannot read (silent-rewrite, 6 cases)
    tip/locale-comma  type "1,5" → "15"  schema ✓ 15  form sent 15
      the number input turned "1,5" into "15": as typed it is refused by the schema, as held it parses as 15, and the form said nothing
    also: tip/hex, tip/nan, tip/overflow, tip/arabic-digits, tip/infinity

✗ tip: the schema accepts a blank input as a number (suspect-accept, 2 cases)
    tip/empty-number  type ""  schema ✓ 0  form sent 0
      the schema accepts a blank input as a number: "" parses as 0
    also: tip/blank-number

✗ name: maxlength=20 splits characters (silent-rewrite, 1 case)
    name/maxlength-zwj  insert "Annabelle Okonkwo👨‍👩‍👧‍👦" → "Annabelle Okonkwo👨‍"  schema ✓ "Annabelle Okonkwo👨‍"  form sent "Annabelle Okonkwo👨‍"
      maxlength=20 cut "Annabelle Okonkwo👨‍👩‍👧‍👦" to "Annabelle Okonkwo👨‍", splitting a character in half, and the schema accepts the broken text

✗ website: the schema accepts a URL that runs script (suspect-accept, 3 cases)
    website/scheme-javascript-case  type "JaVaScRiPt:alert(document.domain)"  schema ✓ "JaVaScRiPt:alert(document.domain)"  form sent "JaVaScRiPt:alert(document.domain)"
      the schema accepts a URL that runs script: "JaVaScRiPt:alert(document.domain)" parses as "JaVaScRiPt:alert(document.domain)"
      shrunk to "JaVaScRiPt:"
    also: website/scheme-javascript, website/scheme-data

✗ email: the form submits values the schema refuses (ui-accepts-invalid, 6 cases)
    email/no-tld  type "ann@localhost"  schema ✗  form sent "ann@localhost"
      the schema refuses "ann@localhost" ("Enter an email address like ann@example.com."), but the form submitted it
      shrunk to "n@o"
    also: email/ip-domain, email/two-at, email/trailing-dot, email/double-dot, email/homoglyph
…
replay: fuzzForm({ ..., only: ["name/markup","email/quoted-local","name/maxlength-zwj","website/scheme-javascript-case","email/no-tld","tip/locale-comma","tip/empty-number"] })
```

In Firefox the same `1,5` leaves the field empty and the tip is sent as 0: the same cause, a different wrong number. With the four bugs fixed, all 77 cases pass in both browsers. The fuzzer also found a bug in the first version of that fix: `.trim().min(1)` accepted a zero-width space as a name.

### How a case runs

1. **Baseline.** Fill every field with `valid`, leave the last field and submit. The schema must accept it, no field may be marked invalid, the submit button must be enabled, the form must submit, and its payload must match the contract; otherwise the report lists the problem and runs no cases.
2. **One field changes.** Reset the form, fill the baseline, then enter one hostile input into one field: typed key by key, inserted at once (line breaks, invisible characters, very long text), or filled whole (date inputs). Leave the field with Tab and read what it holds.
3. **Three verdicts.** The schema's, on the whole form, with the text as entered and with the value the field holds: an issue on the form itself or filed under another field (a password confirmation) still refuses it. The form's: `aria-invalid` on the field or on a field the schema's issues name, the browser's own validation, a disabled submit button (not clicked), error text that is linked to a field (`aria-describedby`, `aria-errormessage`) or sits in a live region, and whether the submit went through. The payload's: every key of what `sent()` returns, against the contract.

The contract is the schema's output, or, with `payload: 'raw'`, the form's text values. It is set by the options, never guessed from the baseline, and the keys of both are compared: a form that corrupts a sibling field when one field changes, leaves a key out, or sends one the contract does not have (a stray `debugValue`) is caught. A key whose value is `undefined` counts as absent, as in JSON; `ignore` exempts a key.

**No submission leaves the page.** While any run is going, your handlers see each submit event as they always do, uncancelled, so React 19 client actions (`<form action={fn}>`) and handlers that check `defaultPrevented` work. A window listener that runs after them, React's included, cancels any submit nobody cancelled; a handler that stops propagation without cancelling is cancelled on the spot. `form.submit()` is stubbed. A form that would have posted natively is reported as a problem, and nothing is sent. Overlapping runs share one guard, which is removed when the last one ends. Requests your own submit handler makes (a `fetch`) are yours: point `sent` at a recorder, not at a live endpoint.

Every case changes one field from a valid baseline, so a finding has its context already minimal.

### What it reports

| Kind                 | Means                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `silent-rewrite`     | The browser changed the input on its way in, the change matters to the schema, and the form said nothing.                                                                            |
| `ui-accepts-invalid` | The schema refuses the value, but the form submitted it.                                                                                                                             |
| `ui-rejects-valid`   | The schema accepts the value, but the form refused it, or marked it `aria-invalid` even as it submitted it.                                                                          |
| `unannounced-error`  | The form refused, but a screen reader would not hear why: no message, no `aria-invalid`, or an unlinked message.                                                                     |
| `payload-mismatch`   | A key of the payload differs from the contract, such as untrimmed text the schema trims, or a sibling field the edit corrupted.                                                      |
| `crash`              | The form threw, or an error boundary replaced it. Different errors are different causes.                                                                                             |
| `suspect-accept`     | The schema accepted an input that is almost always a bug: blank text where empty is refused, `""` as 0, a `javascript:` or `data:` URL, hex, `Infinity`, a date that does not exist. |

Rewrites every browser makes on purpose and that keep the meaning are not findings: a single-line input dropping a line break, an email input trimming spaces, Chromium writing a Unicode domain as punycode, Firefox reading Arabic-Indic digits. A password gets no such allowance: any change to a secret matters.

Each finding names its **cause**, the bug behind it, such as `tip: the number input rewrites what it cannot read`. One cause usually shows in several cases, and the report groups them, so one too-short `maxlength` is one line to fix, not twelve. `report.causes` is what to fix; `report.findings` has every case.

`report.ok` is true only when there are no problems, no findings, no skipped cases and no unreached fields. A schema field with no input form fuzz can drive (a `<select>`, a checkbox, a field that is not on the page) is `unreached`, which proves nothing, so it fails the report until you `ignore` it.

### Seeds, replay and shrinking

Each case has a stable id, `field/tag`. The seed orders the cases with the same hash react-chaos uses for chaos, so the same seed runs the same cases in the same order, and `budget` takes the first N of them. `only: ['tip/locale-comma']` replays one case; `report.replay` lists one case per cause.

The first long input behind each cause is shrunk by deleting characters, halves first, while the same cause still shows (for a crash, the same error, not just any error): `JaVaScRiPt:alert(document.domain)` shrinks to `JaVaScRiPt:`. Maxlength cuts and unannounced errors are not shrunk, since any input long or wrong enough shows them.

| Option    | Meaning                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------- |
| `seed`    | Required. Any string.                                                                           |
| `schema`  | Required. A Standard Schema object schema: the contract the form should agree with.             |
| `driver`  | Required. `vitestDriver(commands)` in Vitest Browser Mode, or `pageDriver()` in your app.       |
| `form`    | Required. The `<form>`, or a function returning it when `reset` replaces it.                    |
| `valid`   | Required. A valid value for every field, as a person types it.                                  |
| `sent`    | Required. Returns the last submitted payload; a new submit must return a new object.            |
| `reset`   | Puts the form back to its first render before each case, such as a rerender with a new `key`.   |
| `budget`  | Run at most this many cases, chosen by the seed.                                                |
| `only`    | Run only these case ids.                                                                        |
| `ignore`  | Fields to leave alone: not fuzzed, not unreached, not in the payload check.                     |
| `payload` | `'parsed'` (default): the payload must be the schema's output. `'raw'`: the form's text values. |
| `fields`  | CSS selectors for fields whose input has no matching `name`.                                    |
| `allow`   | Waive suspect accepts per field, by tag, suspect or case id: `{ website: ['scheme-data'] }`.    |
| `input`   | Turns the form's text values into what the schema receives, when the form converts them first.  |
| `submit`  | A selector for the submit button. Default: the form's first one.                                |
| `settle`  | Your own wait after each action. Default: two animation frames.                                 |
| `shrink`  | `false`, or the most reruns per cause. Default 32.                                              |
| `onCase`  | Called with each case as it finishes.                                                           |

### Drivers, and why not `userEvent`

The point is to see what a real browser does to real input, so the driver matters. Vitest's own `userEvent.type` was the first choice, and it does not tell the truth: in Chromium it types an emoji as two broken halves (`"😀"` arrives as `"��"`), and it reads `{` and `[` as key names (`{x}[y]` arrives as `xUnknown`). `formFuzzCommands` drive Playwright's own keyboard instead: `keyboard.type` for typing, with key events, and `keyboard.insertText` for inserting text at once. Those reproduce the probes the corpus was built from, value for value.

`pageDriver()` runs inside the page, for demos and replay in your app. It enters text through the browser's own editing (`execCommand('insertText')`), so `maxlength` and number and email sanitising apply as they do for a person; on a buggy form, its report matches the Playwright driver's case for case in Chromium and Firefox (a test checks this). It sends no key events, so fields that filter keys in `keydown` behave differently. Use `vitestDriver` in CI.

### Limits

- Flat object schemas, fields matched by input `name`. Text, search, email, URL, tel, password, number and date inputs, and textareas. Nested and array fields, selects, checkboxes, multi-step forms and server-side validation are not covered yet.
- `insert` cases insert text the way an IME commits it. They fire no paste event and set no clipboard data, so `onPaste` handlers are not exercised.
- While a run is going, a `method="dialog"` form, even one unrelated to the form being fuzzed, does not close its dialog, and a fuzzed one is reported as submitting natively. The guard does not yet tell local dialog submission from navigation.
- Boundary inputs longer than 10,000 characters (from a huge `.max()` or `maxlength`) are left out, and the report's `notes` list them.
- It refuses to run in jsdom or happy-dom: they do not sanitise input the way browsers do, so the report would describe a browser nobody uses.
- Without Standard JSON Schema (Zod 3, plain Valibot), fields come from `valid` and their inputs' types, and the corpus has no schema limits to aim at; the report says so in `notes`.
- Browsers differ, and so do their versions: the report names the browser. Run it in more than one.
- A case takes about a quarter of a second. The signup example's 83 cases run in about 20 seconds per browser, plus shrinking.

## Migrating from 0.1 or 1.0

2.0 changes the API. The 2019 releases (1.0.2–1.0.6, then 0.1.0) share the old API; the 0.1 package on npm could not be installed at all ([#10](https://github.com/jchiatt/react-chaos/issues/10)), so few apps should need to migrate.

| 0.1 / 1.0                                               | 2.0                                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `import withChaos from 'react-chaos'`                   | `import { withChaos } from 'react-chaos'` (named exports only)                   |
| `withChaos(C, level, message, runInProduction)`         | `withChaos(C, { level, message, enabled })`                                      |
| On in development, off in production                    | Off everywhere until `enabled` is set on a `ChaosProvider` or an option          |
| `runInProduction: true`                                 | `enabled: true`, or `<ChaosProvider enabled>`; no warning is logged on each wrap |
| A new coin flip on every render                         | One seeded decision per `seed` and `id`                                          |
| Level 10 meant 95%, and levels really failed less often | Level 10 means 100%; each level is exactly `level / 10`                          |
| Throws `Error`                                          | Throws `ChaosError`, with `seed`, `id` and `probability`                         |
| Default level 5                                         | Default probability 0.5, or the provider's `probability`                         |

A 0.1 or 1.0 call such as `withChaos(Profile, 3, 'boom')` becomes:

```tsx
<ChaosProvider enabled={import.meta.env.DEV}>
  <App />
</ChaosProvider>;

const ChaoticProfile = withChaos(Profile, {
  id: 'profile',
  level: 3,
  message: 'boom',
});
```

## What is chaos engineering?

Chaos engineering is the practice of injecting failures into a system on purpose to test how well it copes. You can [read more about it on Wikipedia](https://en.wikipedia.org/wiki/Chaos_engineering).

## Inspiration

- Brandon Dail, [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react), which asks: "What if we had something like `React.ChaosMode` that let you test fault tolerance by randomly breaking some component(s)?"
- Brian Holt, [Chaos Monkeys in Your Browser: What Chaos Engineering Means for the Front End](https://www.youtube.com/watch?v=A4_rRj-4Mv0), React Rally 2018.
- J.C. Hiatt, [Introducing React Chaos](https://www.jchiatt.com/articles/introducing-react-chaos) ([2019 copy](http://web.archive.org/web/20230601075215/https://jchiatt.com/announcing-react-chaos/)).
- Also, watching Jurassic Park the night before writing it.

## Roadmap

Network, language and time chaos, experiments for Playwright, and other ideas are tracked in [#67](https://github.com/jchiatt/react-chaos/issues/67).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).
