# Changelog

## 2.8.0

Form fuzz now works on a form with a dropdown, a checkbox or radio buttons, which is most of them. ([#116](https://github.com/jchiatt/react-chaos/issues/116))

### Dropdowns, checkboxes and radio buttons are set from `valid`

If a form requires one of them, `fuzzForm` used to run no case at all. It typed into the text fields and left the others empty, so the form refused to send, and no message said what to do about it. Now it sets them from `valid` before each case:

```ts
valid: { name: 'Ann Lee', plan: 'team', days: ['mon', 'wed'], terms: true },
```

It finds them by their `name`. A list is for a multiple select, or for several checkboxes under one name.

It does not test their values, and the report says so. It does test one thing of them, the form with nothing chosen there. This is a consent box that the schema requires and the form does not:

```text
✗ terms: the form submits values the schema refuses (ui-accepts-invalid, 1 case)
    terms/empty  left unticked  schema ✗  form sent undefined
```

This works with the browser's own controls, and with what many libraries keep behind the ones they draw. It was tried with Radix, React Aria, MUI and Base UI. The dropdowns of the last two need one line more, and so does a control without a `name`: see below. In Headless UI, Mantine and Ant Design it works for checkboxes, but not for their dropdowns, nor for the radio buttons of Headless UI.

### The report says how to get past a field it cannot set

If the form does not send `valid`, and nothing set one of its fields, the report has a line to copy: `fields: { plan: 'select' }` for a control without a name, or what to do in `reset` for one that cannot be set. The guide has a part on [a form in a page](https://reactchaos.dev/docs/form-fuzz#a-form-in-a-page), with a dropdown from a library, a mocked API and other names in it than in the schema. It also says how long a run takes, and what an app on Vite 5 has to install.

### The report names an input that nobody can type into

MUI and Base UI keep the value of a dropdown in a text input that nobody can see or reach. `fuzzForm` types into it, and reports faults that no person can meet. It still does, so that no case you have goes away. But now a note right by those findings says so, with the line that sets the dropdown instead: `fields: { plan: '[role="combobox"]' }`. For a trap for robots, an unseen input that has to stay empty, it says to put it in `ignore`.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change. The report of a form with only text, number and date fields is the same. So is that of a field in `ignore`. Others can change:

- **A dropdown, checkbox or radio button with a `name`** was `unreached`, and the report not OK. Now it is set, and the report can be OK. If you chose it in `reset` and put it in `ignore`, that still works. Without both, the run is faster.
- **A text input out of sight**, as MUI and Base UI have for a dropdown, gets a note in the report. Its cases and findings are the same.
- **A page that saves a choice the moment it is made** does so during a test, as it did for typed text. Mock what saves, or put the field in `ignore`. `pageDriver()`, which runs in your own app, makes no choice at all, as before. If `reset` chooses what `valid` has, such a field is no longer `unreached`.
- **In the report**, such fields have `choice` in place of `type`, and `reached` is `false`, though they are not in `unreached`. A case with nothing chosen has `unset`.

## 2.7.0

A test of bad responses can now show you what people read when a request fails. ([#112](https://github.com/jchiatt/react-chaos/issues/112)) The printed reports of a blast radius and of bad responses say each cause once, with everything that it covers and what to do about it. ([#111](https://github.com/jchiatt/react-chaos/issues/111)) And a test that holds the date still no longer hangs.

### Read what people read under a bad response

When a request for orders fails, many pages say "You have no orders yet". Nothing is blank, so `runBadResponses` counts it as `held` and the test passes. But the message is not true, and no test says so.

Add one line to the test that you have, with `formatWords` from `react-chaos/experiment`:

```ts
expect(formatWords(report)).toMatchInlineSnapshot();
```

The first run writes the words into your test file:

```ts
expect(formatWords(report)).toMatchInlineSnapshot(`
  "
  orders fail
    orders: "Your orders / You have no orders yet."

  name is missing
    greeting: "Hello, undefined"

  picks fail
    the rest of the page: nothing new, but this is gone: "Picked for you: Rug"
  "
`);
```

Only what differs from the normal page is there. You read it once, and so does whoever reviews the change. From then on, a changed message fails the test. What stands outside the marked parts counts too, such as a fallback or a toast. [The guide](https://reactchaos.dev/docs/bad-responses#read-what-people-read) explains the lines.

It judges nothing: every report is `ok` or not as before.

Words that change each time, such as a date, need a fixed value in the test. For the date, `vi.setSystemTime` works now: see below.

### A page with no error boundary has one thing wrong, not thirty

Most apps start with no error boundary. On a page with six marked parts, `formatBlastRadius` printed 30 violations in 60 lines, one for each part that each crash took down. Nothing said the one fact behind them. Now it does:

```text
Violations:
  ✗ the whole page (escaped), when any of these crashes: menu, search, loans, events, rooms, footer
    No error boundary caught it, so the whole page went down.
    Put one around each part that can fail alone, and one around parts that are no use apart: https://reactchaos.dev/docs/error-boundaries
    replay: ?chaos-fault=menu  ?chaos-fault=search  ?chaos-fault=loans  ?chaos-fault=events  ?chaos-fault=rooms  ?chaos-fault=footer
```

Parts that fall together, whichever of them crashes, are one entry too. They often share one boundary. But an app can also remove or disable them itself. The report cannot tell which, so it says what to do in either case. The guide has [the way from no boundary to a test that passes](https://reactchaos.dev/docs/blast-radius#a-page-with-no-boundary-yet).

### One failed request that takes four parts away is one finding

`formatBadResponses` printed the same advice for each part. Now it names the parts together and gives the advice once. If they are gone, it adds what to do when only one of them failed and took the others along.

### A test that holds the date still no longer hangs

After `vi.setSystemTime('2027-01-02')`, a page that you render in the test shows the same date in every run. But `runBlastRadius`, `runRecovery` and `runBadResponses` read the date to know how long they had waited, so they waited until the test ran out of time. Now they finish, and report the same as on any other day. They also do so in Jest, where `jest.useFakeTimers` can hold the date still and leave `setTimeout` real.

`runOldTab` no longer hangs in such a test either. Its pages are in a browser of their own, and still show the real date.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change, and every report is `ok` or not as before. The report objects, with `violations`, `findings` and their messages, are the same, and so are the printed tables. If you keep the printed text in a snapshot, it changes in these cases:

- **`formatBlastRadius`, crashes that nothing caught:** always. They are now one entry, `the whole page (escaped)`, also when there is only one and when no other part fell with it. Before, there was an entry for each part that fell, or none if none did.
- **`formatBlastRadius`, other crashes:** when one crash broke the hypotheses of two or more parts in the same way, or two or more crashes did it to the same part. In the same way means that the parts fell (`spread`), stayed without what they require (`half-alive`), or did not come back in a report of `runRecovery` (`stuck`).
- **`formatBadResponses`:** when one response broke two or more parts in the same way.

Every other violation or finding prints as before, and so do two parts in one boundary that take each other down. An entry for several crashes has all their replay links in one line.

## 2.6.1

Two fixes for `runOldTab`. It could say `no reload loop. OK` of an app that reloads for ever, when a picture of the page was slow. And on a machine with too much to do, it could give up on a field too soon.

### A page that is still loading has not stopped

Some apps start only once everything on the page is there, at the `load` event of the window. If a picture took longer than `timeout`, 5 seconds unless you change it, the app had not started by then, and nothing had loaded again. The last row of the report took that for a page that had stopped.

Now a page has only stopped after its `load` event and a whole `timeout` in which nothing more was loaded. If a picture never comes, the row is `unreached`, and it says what the page still waited for, such as `image`.

A loop can still hide behind other pauses that are longer than `timeout`, such as slow data. The guide says so now, under [When it can say OK and be wrong](https://reactchaos.dev/docs/old-tab#when-it-can-say-ok-and-be-wrong).

### A field has time to answer on a slow machine

Before the action, every field in `keep` had half a second to say what is in it. On a slow machine, such as a busy CI server, that was sometimes too short. Then the row was `unreached` with "there was no time left", although there was. Or the report said that the field was empty or not on the page, and no deploy was tried. After the action, a field that was there and did not answer in time could be reported as `lost`. Now a field has as long as `timeout` for its answer, and only one that is not on the page is taken for gone.

If a later visit really begins in another way than the first, such as with an empty field or with `ready` on the screen already, the row now says that, and not that the time was up.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change. If a page of yours never ends loading in the last row, a test that was OK can now be `unreached`. Answer the request that never ends in your test, such as with `page.route`. Such a row uses all the time of the run, which is five times `timeout`. So give a test at least 5 seconds more than that, or Playwright can end it before you see the report. With the defaults of both it fits.

## 2.6.0

Somebody has your app open. You deploy, and the files of the old version are gone. Then they click something that loads on demand. A new test shows what they meet, and whether they still have what they typed.

### `runOldTab`, for Playwright

`react-chaos/old-tab` is a new import. It needs one ordinary build of your app, and no second version or proxy. From the moment your test says, every script and stylesheet that the tab has not loaded yet is gone, until the page really loads again:

```ts
const report = await runOldTab(browser, {
  open: async (page) => {
    await page.goto('/signup');
    await page.getByLabel('Your name').fill('Ann Lee');
  },
  action: (page) =>
    page.getByRole('button', { name: 'Read the club rules' }).click(),
  ready: (page) => page.getByRole('dialog', { name: 'Club rules' }),
  keep: (page) => page.getByLabel('Your name'),
});
expect(report.ok, formatOldTab(report)).toBe(true);
```

The report says whether they can go on, whether what they typed is still there, and how often the page loaded again. It tries a host that answers 404 for a missing file, one that answers with the app's page, and a reload that still gets the old page, where some apps reload for ever. If the action asked for no missing file, nothing was tested, and the report is not OK. It has no text from your page unless you ask for it.

It was compared with real deploys of two builds, in apps made with React Router, TanStack Router, Next.js and Astro, and built by Vite, webpack, Rspack, Parcel and esbuild. The guide [Old tabs](https://reactchaos.dev/docs/old-tab) has the test to copy, a way to mend an app, what the test cannot see, and when it can be wrong. ([#55](https://github.com/jchiatt/react-chaos/issues/55))

### The signup example has a button that a deploy breaks

"Read the club rules" opens a dialog that is loaded on demand. In a tab from before a deploy the click empties the page, and the form with it. With `?rules=mended` the page loads once more and the form is as it was. You can [try a deploy](https://reactchaos.dev/examples/signup?rules=planted&deploy=try) with both forms.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change, and no report prints anything else than before. The new import brings no dependency. It uses the Playwright that your tests have.

## 2.5.3

One fix for the Disaster Gallery on a page, `<Gallery>`, when you pass `axe`. It took gigabytes of memory in Firefox, and it could report small links and buttons as too close together when they were not.

### `axe` no longer takes the grid's own cells for buttons of yours

Every cell of the grid is a button, so that you can open it. One of axe's rules, `target-size`, checks that small links and buttons have room around them. It counted the cell as one more button, right around your component. `runGallery` has no such cells and was never affected. In `<Gallery>` three things went wrong:

- **Memory and time.** With a long list of links, axe worked out what each of them leaves free of the cell, again and again. In our [example](https://reactchaos.dev/examples/design-system) the breadcrumbs under `huge-data` blocked the page for most of the run, and Firefox grew to about 5 GB. A browser tab on a phone may not survive that. The whole run now stays at about 0.7 GB, and takes 9 seconds instead of about 50 in Firefox, and 8 instead of about 30 in Chromium.
- **False findings.** A link less than 24 px high could be reported as `axe: target-size`, however far it was from the next one.
- **Missed findings.** With very many links, axe gave up on the rule, and the gallery does not show what axe leaves undecided.

Now axe does not count the cells. For you, your keyboard and a screen reader they are buttons all the time, and you can open them during the run as before.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change. `runGallery` works as before. If you pass `axe` to `<Gallery>`, a `target-size` finding can go away or, with very many links, come up. On this rule it now says what `runGallery` says.

## 2.5.2

Two fixes for the Disaster Gallery on a page, `<Gallery>`. A page that waits for data no longer stops it or spoils its report, and a cell that you open during the run shows its findings at once.

### A page that waits for data no longer stops the gallery

If a `<Suspense>` around `<Gallery>` showed its fallback again while the grid was still being checked, one of two things went wrong:

- The gallery stopped for good with "The gallery stopped: Error: react-chaos: a gallery cell has no slot", and `onReport` was never called.
- It went on, but the cell it was checking at that moment was hidden, so the report called it unreached, with "the container has no layout". The same could happen to a cell that you had opened.

Now the gallery waits until the page is back, checks that cell again, and goes on. `onReport` gets the report it would have got without the interruption. Other galleries on the page do not wait for it. ([#103](https://github.com/jchiatt/react-chaos/issues/103))

We saw it with React 19, and with React 18 when a cell took long to settle. Under `<StrictMode>` the gallery ran again once the page was back, but `onReport` could get such a wrong report first.

### A cell that you open during the run shows its findings at once

An open cell is compared with the `base` cell of its own row, and the gallery used to check the rows strictly from top to bottom. So a replay link to the last of seven rows showed its findings after 20 to 30 seconds. Now the `base` cell of the open case is checked next, and in the same example the findings are there in about a second. It makes no difference whether you came by a replay link or clicked a cell. ([#104](https://github.com/jchiatt/react-chaos/issues/104))

The rows stay where they are, every cell is checked once, and the report has the same order as before.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change. `runGallery` works as before, and no check finds anything else than in 2.5.1.

## 2.5.1

One fix for the Disaster Gallery on a page. Since 2.5.0, `<Gallery>` could throw an error as it left the page, if a cell was open.

### An open cell no longer throws when it leaves the page

The error was `Cannot read properties of null (reading 'offsetWidth')`. Nothing caught it, so it could land in your error log, or fail a test run in which every test had passed. That is how we met it. ([#100](https://github.com/jchiatt/react-chaos/issues/100))

It could happen only in a real browser, with a cell of `<Gallery>` open, when

- your app went on to another page,
- the gallery ran again, because its cases, its seed or its `wrap` had changed, or
- a `<Suspense>` around the gallery showed its fallback again.

The first two went wrong only some of the time, more often where the page was slow to draw. The close button and Escape were safe.

Nothing else was wrong: the verdicts, the findings and the reports were right, and `runGallery` was never affected.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change, and every report is the same as in 2.5.0.

## 2.5.0

When a long name makes your table too wide, or crashes it, the Disaster Gallery now names a field and shows the text it had put there. So you know which cell to look at.

### A finding about a table shows the text that is in it

For a table the report only said `rows = "1 row"`. A finding about rows now has one more line, in the printed report and in `<Gallery>`:

```
✗ orders-table × unbreakable: escapes-container table: pokes 161px out of the 320px container
    in it: "Rechtsschutzversicherungsgesellschaftenvorstandsvorsitzender" (rows[].customer)
    rows = "1 row"
```

After a crash, it shows the text that the error names and the field it comes from, or else what the condition wrote in the first row. Under `null-data` it names the fields that were `null`. This line never quotes your own rows, which may hold real names: where the text is yours, or was made from yours, you get the name of the field. Other parts of a report still can, as before: `overlap` and `truncated` quote the text on the screen. So test with rows that you made up. [The guide](https://reactchaos.dev/docs/disaster-gallery#what-a-finding-says-about-your-rows) has the rules.

### In `<Gallery>`, a cell that sticks out no longer covers its own findings

A table that was too wide was drawn over the words beside it. Now the panel makes room for all of the cell, and scrolls it where the screen is too narrow, such as on a phone. The cell is measured as before, so its verdict is the same.

### `huge-data` gives rows with a `bigint` id their own ids

It repeated a `bigint` id as it was, so React reported duplicate keys, and the gallery printed a `console-error` that was not your component's fault. The new rows now get new ids, as they do when the id is a number.

### `defineCase` accepts a component typed `any`

`data`, `text` and `keep` were refused with "Type 'string' is not assignable to type 'never'". That also happened when the import of the component did not resolve, or came from JavaScript without types, and the message hid the real cause. A misspelt name is still an error if the component has types.

### Form fuzz says what to do about a hidden input that nobody types into

If a field's input is `type="hidden"`, the report told you to name the input a person types into. That is right for a component library's number field, but a token has no such input. The message now gives both ways out:

```
? token unreached: its input is type="hidden", which form fuzz does not drive yet; name the input a person types into with fields: { token: '<selector>' }, or leave this field out with ignore: ['token'] if nobody types into it. That proves nothing.
```

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change.

- If you compare the printed report with a saved one, a finding about rows may have one new line right under it. It starts with `in it:` or with the name of the prop and a row, such as `rows[0]`. No other line changes, unless your rows have `bigint` ids.
- In the data, such a finding has a new field, `rows`, with the same line. `values` is as it was.
- If your rows have `bigint` ids, the `console-error` about duplicate keys under `huge-data` goes away. A test that was red only for that turns green. As with numbers and strings, each new row gets its own value in every field that is an id, `customerId` too. A component that looks up a customer by it must cope with one that it does not find.
- If you have `<Gallery>` in a production build, give each case an `id` and a `name`. This is not new, but the guide did not say so: without them, minifiers change the names, the strings that the seed picks, and the replay links.
- TypeScript no longer refuses `text`, `images`, `data` or `keep` on a component that takes no props at all. The report still names a `text` or `data` slot that has no value.
- If you compare the printed form fuzz report with a saved one, the line about a field whose input is `type="hidden"` is longer. No other line of that report changes, and no verdict does.

## 2.4.0

You can now give the Disaster Gallery a row just as your API sends it, with its dates and status codes. What it then finds is wrong with your component, and not with the text that the gallery wrote over `paid`.

### The gallery leaves dates and codes in your rows alone

The text conditions of the Disaster Gallery (`long-text`, `unbreakable`, `pseudo`, `emoji` and `rtl`) replace the text in your sample rows. They also replaced `2026-12-31T10:00:00Z` and `paid`. So a list that formats a date, or looks up the colour of a status, crashed in five columns, and the report said that your component was broken when it was not. ([#95](https://github.com/jchiatt/react-chaos/issues/95))

- **Dates and times stay as they are**, whatever the field is called, if they are written as programs write them: `2026-12-31`, `2026-12-31T10:00:00Z`, `2026-12-31 10:00:00+00`, `09:30`. You do not have to do anything. A date inside a sentence is still text.
- **You name the fields that hold codes**, with `keep` on the case, or in a story's `parameters.chaos.gallery`:

  ```tsx
  defineCase(OrdersTable, {
    base: { rows },
    data: ['rows'],
    keep: ['status', 'currency'],
  });
  ```

  The gallery does not guess, because `paid` is a code and `mug` is a title. A name that no row has is a problem in the report, and a type error if your rows have a type. Naming a date or an id as well does no harm.

- **A crash tells you about `keep`.** If a text condition crashes a component or breaks an image in it, and `keep` names none of the text it replaced, the report has a hint. It says what to add to the case, and lists the fields that were replaced. In the data it is the cell's `hint`.
- **`uid`, and names such as `user_uuid` and `orderUuid` count as ids.** They are kept, and each of the 500 rows gets its own.

Titles, names and all other text are replaced as before. [The guide](https://reactchaos.dev/docs/disaster-gallery#rows-from-your-api) shows how to use it with rows from an API.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change.

- Crashes and other findings go away if they came only from a date that was replaced, or from an id with one of the new names. If you had put `skip` on a case for that, you can take it out.
- Sometimes a crash on a date hid another one behind it, such as on a status. You now see that one.
- A cell becomes a dash if its rows hold no text but such dates and ids, because the condition would change nothing.
- `null-data` no longer sets `uid` and the other new ids to `null`, and does still set dates and `keep` fields to `null`.
- The gallery no longer looks for a date on the screen when a row has other text or a number. If a row's date was the only thing in it that your component showed, the cell is now `?`. Take out what it does not show.
- If you compare the printed report with a saved one, a crash or a broken image under a text condition may have a few more lines, the hint.

## 2.3.3

Two fixes for ids in the Disaster Gallery: the ones that a library makes up, and the ones that the gallery makes up for `huge-data`. And three small things in form fuzz.

### The rows of `huge-data` have ids that your component could really get

`huge-data` repeats your sample rows until there are 500, and gives each its own id. To an id that was a string it added `-0`, `-1`, `-2` and so on. So `42` became `42-0`, and a UUID was no longer a UUID. A component that calls `BigInt(id)`, or checks its ids, crashed, and the report said that your component was broken when it was not.

Now your own rows keep their ids, and a new row gets one of the same form ([#93](https://github.com/jchiatt/react-chaos/issues/93)):

- `42` is followed by `43`, `usr_42` by `usr_43`, and `0042` by `0043`.
- A UUID stays a valid UUID of the same version. A ULID and a MongoDB ObjectId stay valid too.
- An id with no number to count up, such as `mug`, still becomes `mug-1`.

### The gallery gives the same report on every run, also with random ids

Some component libraries make up an id each time a component mounts. Most of Mantine's look like `mantine-1xk93mzqa`, and the gallery left those out of its selectors. But about 1 in 19 has no digit, such as `mantine-hxrsbtois`, and it took that for an id you had written. Then the selector changed from run to run, and a finding that was already in `base` was counted again in other columns.

Now an id that was made up is left out, whatever it looks like and whichever library made it. The ids you write are still in the selectors. ([#90](https://github.com/jchiatt/react-chaos/issues/90))

To tell them apart, the gallery renders the component again when a finding would show an id without a digit. It renders it to text only, with `react-dom/server`, so nothing is mounted and no effect runs. [The guide](https://reactchaos.dev/docs/disaster-gallery#how-a-finding-names-its-element) says how it decides, and which ids it cannot tell.

### Form fuzz

- The `replay` line names a case once, also when it is the example for two causes.
- If the input with a field's name is `type="hidden"`, as in React Aria's `NumberField`, the report now says that `fields` can name the input a person types into.
- [The guide](https://reactchaos.dev/docs/form-fuzz#fuzz-your-own-form) says what to do about a field that turns `1000` into `1,000` as you leave it.

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change.

- `huge-data` has other ids than before. If your component shows its ids and you compare the report with a saved one, the text or the size in a finding may differ. If another prop names a row by its id, such as `selectedId`, that row is now there, so the cell may show it as selected.
- If you had put `skip: ['huge-data']` on a component because of its ids, you can take it out.
- With a library that makes up ids, the report may have fewer findings than before, and other selectors. If you wrote every id yourself, or they come from `useId`, it is the same as before.
- Two elements with the same classes and made-up ids get the same selector. So if one is broken in `base` and the other only under a condition, the second is marked as in `base`, as it always was for ids from `useId`. Mend the first, and the second is reported.
- A component, and your `wrap`, may be called more often than it is mounted. That matters only if you count renders.
- If you compare the printed form fuzz report with a saved one, the message for a hidden input is longer, and a `replay` line that named a case twice is shorter.

## 2.3.2

Two fixes for the Disaster Gallery. Both came from trying it on MUI, Ant Design and Mantine, where too many cells were marked `?`, which means that the cell proves nothing.

### Text sized in `rem` is tested at twice the size

`font-200` doubled the font size of the component's container. Text in `em` and `%` follows that. Text in `rem` follows the page's root element, so it stayed as it was, and its cell was `?`. Most component libraries and Tailwind use `rem`.

Now `rem` grows too, and spacing in `rem` with it, as it does for a reader who chose a larger font in the browser's settings. You do not need an option or a wrapper. ([#88](https://github.com/jchiatt/react-chaos/issues/88))

This works in `<Gallery>` as well, and the page around it does not move. Text in `px` is still `?`, because a reader's setting does not enlarge it either.

### An avatar that shows initials passes `img-404`

If an avatar's name is only in the photo's `alt`, it goes when the photo fails. The cell was `?` for that, even with initials in the photo's place. Now it is clean. If other text goes with the photo, or the cell is left blank, it is still `?`. ([#89](https://github.com/jchiatt/react-chaos/issues/89))

### Upgrading

`npm install react-chaos@latest`. Nothing in your code has to change, but **`font-200` may now fail a test that passed**:

- A component with text in `em` and spacing or widths in `rem` was tested with larger text in spacing that had not grown. Now both grow, so its text may be cut off or its box may poke out. That is what a reader with a larger font sees. The other way round, a box in `rem` that was too small for its text may now fit.
- A component with text in `rem` was `?`, and now gets a real result.

If you pass `axe`, a contrast finding may disappear under `font-200`. WCAG asks for less contrast in large text, and text in `rem` is now large there. The finding stays in the other columns.

If you had put `skip: ['font-200']` on components with `rem` text, you can take it out. The workaround from #88 gives the same results as before, and you can take that out too.

If you compare the printed report with a saved one, the message for text that did not grow has changed: it now says that `rem` grows.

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
