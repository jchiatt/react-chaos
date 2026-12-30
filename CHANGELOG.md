# Changelog

## 2.3.1

`runBadResponses` could say `OK` when it should not. It mounts your page once for each bad response. If a cache outside the page kept what one response left, the page did not start afresh for the next one. So a page that shows nothing while it loads could pass.

### Who is affected

A test where one client serves the whole sweep, such as a React Query client at the top of the file. If your test makes a new one for each mount, or clears it in `reset`, its reports were right.

The report now says so and is not `ok`. The row is `unreached`, and the problem names the earlier response and the part:

> "no answer" was served to a page that did not start afresh: "dashboard" looked from the start as "profile is null" had left it, so a cache or a store outside the app kept that. Pass the app as a function that makes a new one, or clear it in reset.

**A test that passed before may fail now.** That is right: the row had not tested your page. To mend it, make the client in a function, and pass that in place of the element:

```tsx
const app = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>
  );
};
const report = await runBadResponses(app, options);
```

[The guide](https://reactchaos.dev/docs/bad-responses#if-your-app-has-a-cache) now has these lines for React Query, SWR, Apollo Client and React Router. Each is run in our own tests.

Two other things can look like a cache, though rarely. A spinner that `React.lazy` loads may first arrive during a bad response: load it before the test. And messages in a store of their own, such as toasts, may still be there on the next mount: clear them in `reset`.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change, unless a test fails as above.

## 2.3.0

2.1 and 2.2 break parts of your page on purpose. But many pages fail without a crash: a field comes back `null`, a component returns `null`, and people look at nothing. 2.3 finds those.

### Find the part that goes blank

`runBadResponses` from `react-chaos/experiment` gives your page one bad response at a time, in an ordinary test. Every part you marked with `<SteadyState>` must still be there, with something in it. A message such as "Profile unavailable" is enough.

```tsx
const report = await runBadResponses(<Page />, {
  mount: (element) => render(element),
  ready: () => screen.findByText('Welcome back, Ada'),
  responses: {
    'profile is null': (served) =>
      server.use(
        http.get('/api/me', () => served(HttpResponse.json({ profile: null }))),
      ),
  },
  reset: () => server.resetHandlers(),
});
expect(report.ok, formatBadResponses(report)).toBe(true);
```

You choose the responses: a field that is `null`, a field that is missing, a request that fails, one that never gets an answer. They can come from Mock Service Worker, as here, or from any stub of your own. React Chaos does not touch `fetch`.

- **A part that a fallback rightly replaces** goes in `mayFall`, for that response only. It may be gone, and it may not be blank.
- **A response your page never asked for does not pass.** `served` is the proof that it did. If a cache still had the good data, the report says so.

[The guide](https://reactchaos.dev/docs/bad-responses) has a test you can copy, and says when a report can be `OK` and be wrong.

### Upgrading

`npm install react-chaos@latest`, which leaves it a dev dependency if it is one. Nothing in your code has to change: `runBlastRadius`, `runRecovery` and their reports are as they were in 2.2.

## 2.2.0

2.1 tells you what a crash takes down with it. 2.2 also checks that it comes back.

### Find a "Try again" that leads nowhere

`runRecovery` from `react-chaos/experiment` does what `runBlastRadius` does, and then goes on. After each crash it lets the broken part work again, calls your `recover` function to do what a person would do, and expects every part that was up before to be up again. One that is not is `stuck`:

```tsx
const report = await runRecovery(<Checkout />, {
  mount: (element) => render(element),
  recover: () =>
    fireEvent.click(screen.getByRole('button', { name: 'Try again' })),
});
expect(report.ok, formatBlastRadius(report)).toBe(true);
```

It finds a Pay button that stays disabled after the card field is back, and a fallback that has no button at all. If a part may stay away until the next visit, name its crash in `except`. [The guide](https://reactchaos.dev/docs/blast-radius#check-the-way-back) has a test you can copy.

### Say that a part is out of use

If the card field crashes and your page disables the Pay button, the page is right. But 2.1 called the button `half-alive`, because it was still mounted. Now you can say when a part can be used:

```tsx
<SteadyState id="pay" requires={['card']} available={cardWorks}>
  <button disabled={!cardWorks}>Pay</button>
</SteadyState>
```

With `available={false}` the part counts as down, and stays mounted. It does not hide a mistake: disabling a part that has nothing to do with the crash is still reported. A part has to be available before the crash to be judged, so one that is not is named as a problem, and the report is not `ok`. [More in the guide](https://reactchaos.dev/docs/blast-radius#a-button-that-is-disabled-on-purpose).

[@BalderSKY](https://github.com/BalderSKY) built `available`, in [#81](https://github.com/jchiatt/react-chaos/pull/81). Thank you!

### Upgrading

`npm install --save-dev react-chaos@latest`. Your tests keep their verdicts: nothing changes in a report until you use `available` or `runRecovery`, except for one line of print. When a part was already gone before a crash, the legend under the table now says "down, allowed or not judged", because it was not judged. A snapshot of such a report needs an update.

Two rare cases in TypeScript:

- `formatBlastRadius` now takes either report. A function you typed as `typeof formatBlastRadius`, but that takes only a `BlastRadiusReport`, has to accept a `RecoveryReport` too.
- `SteadyStateProps` has a new optional `available`. If an interface of yours extends it and already has an `available` of another type, use `Omit<SteadyStateProps, 'available'>`.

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
