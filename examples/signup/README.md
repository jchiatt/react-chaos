# Signup: fuzzing a form against its schema

![The Fuzz Lab beside the Kiln Club signup form: replaying tip/locale-comma left 15 in the tip field and on the member card, and the panel lists seven causes from four planted bugs](./fuzz-lab.png)

The Kiln Club signup form has a name, an email, a website and a tip, a Zod schema, and four planted bugs that real forms ship every day. `react-chaos/forms` finds all four without being told where they are, by typing hostile input into the real form and comparing what the schema, the form and the payload each make of it.

## Run it

From a fresh clone:

```sh
cd examples/signup
npm ci
npx playwright install chromium firefox webkit   # once
npm run dev          # open the printed URL
npm test             # the fuzz test, then the old tab, as CI runs them
npm run test:old-tab # the old tab alone, in Chromium, Firefox and WebKit
npm run fuzz:watch   # the same, in a visible browser: watch it type
npm run build        # type-check and build
```

The example runs react-chaos straight from `../../src`, so it needs nothing built or installed at the repository root.

## The Fuzz Lab

The dark panel runs `fuzzForm` in your browser, against the form you can see: it remounts the form for each case, types the input, leaves the field and submits.

- **Planted / Fixed** switches each bug on its own (`?fixed=tip,name`, or `?form=fixed` for all four).
- **Fuzz this form** runs every case, about 80, and lists the causes it found. With bugs planted, it says whether it found exactly the causes CI expects.
- **Click a cause or a row** to type that case into the form slowly, and watch the browser rewrite it: `1,5` lands in the tip field as `15` in Chrome, and the member card says you tipped $15.00. The address then leads to that case (`?case=tip/locale-comma`), and **Put my entries back** returns what you had typed yourself.
- **Copy as text** copies the `formatFormFuzz` report.

The panel uses `pageDriver()`, which types through the browser's own editing. CI uses Playwright's keyboard (`vitestDriver`); on this form the two drivers find the same 29 findings from the same 7 causes in Chromium.

## The planted bugs

All four live in [`src/schema.ts`](./src/schema.ts) and [`src/SignupForm.tsx`](./src/SignupForm.tsx), each behind its own switch.

**1. Tip: `type="number"` with `z.coerce.number()`.** A number input drops what it cannot read, and the browsers drop it differently: `1,5`, as most of Europe writes 1.5, arrives as `15` in Chromium and as `""` in Firefox. `z.coerce.number()` turns `""` into 0, so an empty tip passes as $0. Causes: `tip: the number input rewrites what it cannot read` (`1,5`, `0x10`, `NaN`, `1e309`, `١٢`, `Infinity`) and `tip: the schema accepts a blank input as a number`. The fix is a text input with `inputMode="decimal"` and a pattern that takes a comma or a dot.

**2. Name: `maxLength={20}` against `.max(40)`.** The input stops at 20 UTF-16 units without a word, though the schema allows 40, and it counts units, not characters: a family emoji is eleven, so it gets cut in half and the schema accepts the broken text. Causes: `name: maxlength=20 cuts text the schema allows` and `name: maxlength=20 splits characters`. The fix drops `maxLength` and lets the schema's message say when a name is too long.

**3. Website: `z.url()` accepts `javascript:`.** `z.url()` accepts any scheme, so `javascript:alert(1)` is stored and sent as a member's website. The member card renders it as a link, where React 19 blocks `javascript:` URLs (it swaps in one that throws); an email, a server-rendered page or another renderer showing the stored value might not. Cause: `website: the schema accepts a URL that runs script` (`javascript:`, `JaVaScRiPt:`, `data:`). The fix is `z.url({ protocol: /^https?$/ })`.

**4. Email: an inline check that drifted from the schema.** The form gates on `/^\S+@\S+$/` while the server uses `z.email()`, so `ann@localhost` is sent; and the inline error is shown but not linked to the field, with no `aria-invalid`. Causes: `email: the form submits values the schema refuses` and `email: its error is not announced`. The fix gates on the same schema and links the error with `aria-describedby`.

A fifth bug was in the fix, not planted: the first fixed name schema was `.trim().min(1)`, and the fuzzer showed it accepts a zero-width space, which `.trim()` leaves. The schema now insists on one visible character.

## The button that a deploy breaks

"Read the club rules" opens a dialog whose code is loaded on demand. Few people read the rules, so that is a good idea, until you deploy: a tab that was open before asks for a file that is gone. Nothing catches the error, so the click empties the page, and the form with it. Form fuzz does not find this. [`e2e/old-tab.spec.ts`](./e2e/old-tab.spec.ts) does, with `runOldTab` from `react-chaos/old-tab`, in Chromium, Firefox and WebKit:

- **planted** must be stuck and blank, with both fields lost;
- **mended**, at `?rules=mended`, must open the rules after one reload, with both fields as they were.

The bug is in [`src/ClubRules.tsx`](./src/ClubRules.tsx). [`src/afterDeploy.ts`](./src/afterDeploy.ts) mends it: it keeps what was typed and loads the page again, once. With `&deploy=try` added (`?rules=planted&deploy=try`) there is also a box that lets you deploy under your own tab ([`src/TryDeploy.tsx`](./src/TryDeploy.tsx)). It only pretends, and the test does not use it. The guide [Old tabs](https://reactchaos.dev/docs/old-tab) has more about it.

## Form fuzz in CI

[`src/signup.fuzz.test.tsx`](./src/signup.fuzz.test.tsx) runs in Vitest Browser Mode, in Chromium and Firefox, with Playwright typing:

- **fixed** must pass every case, so a new disagreement between the schema and the form fails the build;
- **buggy** must show exactly the seven planted causes, no more and no fewer, including `1,5` arriving as 15 in Chromium and as 0 in Firefox.

The report is printed in the test output.
