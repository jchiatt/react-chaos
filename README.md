# 🔥🐒💥 React Chaos

<!-- The empty links, here and below, keep old addresses working: headings this page had before its details moved to the guides. -->

<a id="what-is-chaos-engineering"></a>[Chaos engineering](https://en.wikipedia.org/wiki/Chaos_engineering) for your React apps: break them on purpose, and see how well they cope.

You have error boundaries, and have probably never seen them work. React Chaos makes the parts you choose throw while they render, so you see what a crash does to the page before your users do. It is off until you turn it on. The same seed breaks the same parts every time, so any failure can be replayed.

It also answers five questions your tests may not ask:

- **[What does one crash take down with it?](#measuring-the-blast-radius)**
- **[Which part goes blank when a response is bad?](#finding-blank-parts-bad-responses)**
- **[Which layouts break on real content?](#finding-layout-breakage-the-disaster-gallery)**
- **[Where does a form disagree with its schema?](#fuzzing-forms)**
- **[What does a deploy do to a tab that is open?](#deploying-under-an-open-tab)**

Try it on [reactchaos.dev](https://reactchaos.dev), a page you can break. The [guides](https://reactchaos.dev/docs) there have tests to copy.

## Install

```sh
npm install --save-dev react-chaos
```

It works with React 18 and 19, and comes as ESM and CommonJS with TypeScript types. The answers to the five questions need version 2.1 or later, the one about bad responses needs 2.3, and the one about deploys needs 2.6. `npm ls react-chaos` shows what you have.

If your app itself imports `<Chaos>` or `<SteadyState>`, and the place that builds or runs it leaves out dev dependencies, install react-chaos as a normal dependency: `npm install --save-prod react-chaos`.

## Usage

This test crashes the news and checks that the rest of the page stands. In a project with React, install what it needs, save it as `page.test.tsx`, and run it with `npx vitest run`:

```sh
npm install --save-dev react-chaos react-error-boundary vitest jsdom @testing-library/react
```

```tsx
// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from 'react-error-boundary';
import { test } from 'vitest';
import { Chaos, ChaosProvider } from 'react-chaos';

function Page() {
  return (
    <>
      <h1>Good morning</h1>
      <ErrorBoundary fallback={<p>No news right now.</p>}>
        <Chaos id="news">
          <p>Today: rain, then sun.</p>
        </Chaos>
      </ErrorBoundary>
    </>
  );
}

test('the page stands when the news crashes', () => {
  render(
    <ChaosProvider enabled faults={['news']}>
      <Page />
    </ChaosProvider>,
  );
  screen.getByText('No news right now.');
  screen.getByText('Good morning');
});
```

It passes: the news crashed, its boundary showed the fallback, and the heading is still there. Take the `ErrorBoundary` away and run it again. Now the crash takes the whole page, and the test fails.

<a id="options"></a><a id="the-thrown-error"></a>`<Chaos>` marks what may fail. `withChaos(Component, options)` does the same for a component, and `useChaos(options)` from inside one. [Getting started](https://reactchaos.dev/docs) shows all three, and the [API reference](https://reactchaos.dev/docs/api) has every option.

## Turning it on

To see your fallbacks in the running app, let a link turn chaos on:

```tsx
import { createRoot } from 'react-dom/client';
import { ChaosProvider, readChaosSeedFromLocation } from 'react-chaos';

const seed = readChaosSeedFromLocation();

createRoot(document.getElementById('root')!).render(
  <ChaosProvider enabled={seed !== undefined} seed={seed}>
    <App />
  </ChaosProvider>,
);
```

With no seed, your app is as it was. At `/?chaos=qa-1` each part you marked has a chance of one half to crash, unless you set its `probability` or `level`. Change `qa-1` to anything else to roll again.

**Anyone with the link can turn chaos on**, so do this in preview and staging builds. The library never reads the address by itself.

The guide [Turning chaos on](https://reactchaos.dev/docs/turning-chaos-on) shows how to keep chaos on from page to page, and how to break one part by its name.

### With server rendering (Next.js)

**Never leave `enabled` always on.** Error boundaries do not run on the server, so the first part that fails stops `next build`. Read the switch from the address in a client file instead. The guide [has that file](https://reactchaos.dev/docs/turning-chaos-on#with-nextjs).

## Seeds and replay

Whether a part fails depends on the seed, the part's `id` and its probability, and on nothing else. The same link breaks the same parts on every reload and every machine, so you can send it to a colleague. Read more in [The seed decides](https://reactchaos.dev/docs/turning-chaos-on#the-seed-decides).

## Using this with error boundaries

React Chaos shows you where your boundaries are. Where they should go is the question Brandon Dail asked in [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react) ([2019 copy](https://web.archive.org/web/20191210213213/https://aweary.dev/fault-tolerance-react/)): "If this component crashes, should its siblings also crash?" [Where boundaries should go](https://reactchaos.dev/docs/error-boundaries) helps you answer it. React Chaos has no boundary of its own. The examples use [`react-error-boundary`](https://github.com/bvaughn/react-error-boundary), and any other works too.

## Measuring the blast radius

<a id="how-a-sweep-runs"></a><a id="the-rules"></a><a id="the-report"></a><a id="replaying-one-fault"></a><a id="limits"></a>`runBlastRadius` crashes each part of a page in turn, in an ordinary test, and shows which other parts went down with it. You say what has to survive, and what is no use without what. Here a shop has a boundary around its card field alone, so the Pay button outlives the field it needs:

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

From 2.2 on, [`runRecovery`](https://reactchaos.dev/docs/blast-radius#check-the-way-back) also checks that "Try again" brings the page back.

Guide: [Blast radius](https://reactchaos.dev/docs/blast-radius).

## Finding blank parts: bad responses

A page can also fail without a crash. A field comes back `null`, a component returns `null`, and people look at nothing. No error is logged. `runBadResponses` gives your page one bad response at a time, in an ordinary test, and finds the part that goes blank or vanishes. Here a dashboard gets no profile:

```text
Bad responses: 0 of 1 held, 1 broken, 0 escaped, 0 unreached. NOT OK

response \ region  dashboard
profile is null    ✗          ✗ broken

● has content   ○ gone, allowed or with another part   ✗ broken   · not judged

Findings:
  ✗ dashboard (blank), when: profile is null
    "dashboard" is on the page with nothing to see in it. Say there what is wrong. If it is a skeleton that waits, give it aria-busy="true".
```

You choose the responses, with [Mock Service Worker](https://mswjs.io) or any stub of your own. React Chaos does not touch `fetch`.

A failed request can also leave a page that says "You have no orders yet". That is content, so the test passes. From 2.7 on, `expect(formatWords(report)).toMatchInlineSnapshot()` writes into your test [what people read](https://reactchaos.dev/docs/bad-responses#read-what-people-read) under each bad response, for you to judge.

Guide: [Bad responses](https://reactchaos.dev/docs/bad-responses).

## Finding layout breakage: the Disaster Gallery

<a id="conditions"></a><a id="what-counts-as-broken"></a><a id="limits-1"></a>`runGallery` renders your components in a real browser with long labels, right-to-left text, missing data, 500 rows and broken images. It finds what is cut off, overlapping or gone, and needs no screenshot to compare with. From 2.4 on, a table can get [its rows as your API sends them](https://reactchaos.dev/docs/disaster-gallery#rows-from-your-api), and from 2.5 on, a finding about it [names the field](https://reactchaos.dev/docs/disaster-gallery#what-a-finding-says-about-your-rows) to look at. One finding from its report on a button:

```text
✗ button × long-text: clipped button: text needs 383×20, has 156×20
    label = "Enregistrer les modifications et revenir au tableau de bord"
    replay ?gallery-seed=my-library&gallery-case=button&gallery-condition=long-text
```

Guide: [Disaster Gallery](https://reactchaos.dev/docs/disaster-gallery).

## Fuzzing forms

<a id="how-a-case-runs"></a><a id="what-it-reports"></a><a id="seeds-replay-and-shrinking"></a><a id="drivers-and-why-not-userevent"></a><a id="limits-2"></a>`fuzzForm` types about 85 awkward values into your real form, in a real browser. It compares what the schema says, what the form shows and what it sends. It works with Zod, Valibot, ArkType and any other [Standard Schema](https://standardschema.dev). One bug it found in a form with a tip, where `1,5` is how much of Europe writes one and a half:

```text
✗ tip: the number input rewrites what it cannot read (silent-rewrite, 6 cases)
    tip/locale-comma  type "1,5" → "15"  schema ✓ 15  form sent 15
      the number input turned "1,5" into "15": as typed it is refused by the schema, as held it parses as 15, and the form said nothing
    also: tip/overflow, tip/infinity, tip/nan, tip/arabic-digits, tip/hex
```

Guide: [Form fuzz](https://reactchaos.dev/docs/form-fuzz).

## Deploying under an open tab

Somebody is filling in your form while you deploy. The files their tab has not loaded yet are gone. Then they click something that loads on demand. `runOldTab` plays that in a Playwright test, with one ordinary build, and says whether they can go on and still have what they typed. Here the click takes the page with it:

```text
Old tab: 0 of 2 held, 2 broken, 0 unreached. NOT OK
Gone after the deploy: /assets/Rules-BFtURGdX.js

✗ the missing files answer 404
    stuck: the page did not load again, and `ready` never came
    lost: getByLabel('Your name') is not on the page any more
    blank: there is nothing on the screen
```

Guide: [Old tabs](https://reactchaos.dev/docs/old-tab).

## Examples

Three small apps with bugs planted in them, live and with their source:

- A shop with two boundaries in the wrong place: [live](https://reactchaos.dev/examples/storefront), [source](https://github.com/jchiatt/react-chaos/tree/master/examples/storefront)
- A design system with one bug in each of seven components: [live](https://reactchaos.dev/examples/design-system), [source](https://github.com/jchiatt/react-chaos/tree/master/examples/design-system)
- A signup form with four bugs, and a button that a deploy breaks: [live](https://reactchaos.dev/examples/signup), [source](https://github.com/jchiatt/react-chaos/tree/master/examples/signup)

## Migrating from 0.1 or 1.0

2.0 has a new API, and chaos is now off until you turn it on. A call such as `withChaos(Profile, 3, 'boom')` becomes `withChaos(Profile, { id: 'profile', level: 3, message: 'boom' })`. The [migration guide](https://reactchaos.dev/docs/migrating) has the rest.

## Inspiration

- Brandon Dail, [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react), which asks: "What if we had something like `React.ChaosMode` that let you test fault tolerance by randomly breaking some component(s)?"
- Brian Holt, [Chaos Monkeys in Your Browser: What Chaos Engineering Means for the Front End](https://www.youtube.com/watch?v=A4_rRj-4Mv0), React Rally 2018.
- J.C. Hiatt, [Introducing React Chaos](https://jchiatt.com/articles/introducing-react-chaos) ([2019 copy](http://web.archive.org/web/20230601075215/https://jchiatt.com/announcing-react-chaos/)).
- Also, watching Jurassic Park the night before writing it.

## Roadmap

Network, language and time chaos, and other ideas are tracked in [#67](https://github.com/jchiatt/react-chaos/issues/67).

## Contributing

See [CONTRIBUTING.md](https://github.com/jchiatt/react-chaos/blob/master/CONTRIBUTING.md).
