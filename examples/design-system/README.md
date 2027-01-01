# Design system: the Disaster Gallery

![The Disaster Gallery over buggy Kiln UI: the button's French label is clipped, the badge fails contrast, the user card's name is cut short with no title, and the toast's action is drawn over its message, each outlined in red with its reason](./gallery.png)

Kiln UI is the tiny design system behind the [Kiln storefront](../storefront): a button, a badge, an avatar, a user card, a toast, breadcrumbs and a members table. Each hides one realistic bug that works fine with the demo content and breaks with real content. `react-chaos/gallery` finds all seven without being told where they are, and with no screenshot approved first.

## Run it

From a fresh clone:

```sh
cd examples/design-system
npm ci
npx playwright install --with-deps chromium firefox webkit   # once, for the test
npm run dev     # open the printed URL
npm test        # the same gallery, headless in all three, as CI runs it
npm run build   # type-check and build
```

On Linux `--with-deps` also installs the system libraries that the browsers need, and asks for your password. To test in Chromium alone, install only that and run `npm test -- --project chromium`.

The example runs react-chaos straight from `../../src`, so it needs nothing built or installed at the repository root.

## The page

The grid has one row per component and one column per condition. Every cell is the real component, rendered by the gallery under that condition at its container width (the dashed box):

- **Red outline** with a label: what broke and where. Hover for the reason; the badge in the corner counts the findings new to that column.
- **Dashed red**: the same finding as in the `base` column, so it is the component's bug, not the condition's, and it counts once.
- **✓** clean, **? unreached** (the hostile value never reached the screen, so the cell proves nothing), **n/a** (the condition changes nothing for this component).
- **Click a cell** to replay it alone above the grid, with its findings, the exact values it got and a replay link: `?gallery-seed=kiln-ui&gallery-case=toast&gallery-condition=long-text` reopens it. Click a finding to make its outline pulse.
- **Buggy / Fixed components** switches the system (`?ds=fixed`). Fixed must be clean everywhere.
- **Roll a seed** picks new strings for every slot (`?gallery-seed=…`).

## The planted bugs

Each lives in its component under [`src/kiln`](./src/kiln), behind `mode === 'buggy'` or an `.is-buggy` rule in [`kiln.css`](./src/kiln/kiln.css). [`src/planted.ts`](./src/planted.ts) lists exactly what each must break.

| Component    | Bug                                                                | Found as                                                                           |
| ------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Button       | A fixed 128 px width with `nowrap` and `overflow: hidden`.         | `clipped` under long text, unbreakable, font 200%; `escapes-container` when narrow |
| Badge        | A "muted clay" text token at about 2:1 contrast.                   | `axe` (color-contrast) in base, so every column marks it "as in base"              |
| Avatar       | Always an `<img>`, with no initials fallback.                      | `broken-image` under empty and image 404                                           |
| UserCard     | The name's ellipsis has no `title`.                                | `truncated` under long text, unbreakable, narrow, font 200%                        |
| Toast        | The action is absolutely positioned over padding sized for "Undo". | `overlap` under long text, unbreakable, pseudo-locale, emoji                       |
| Breadcrumbs  | It reads the last item's label without checking there is one.      | `crash` under empty                                                                |
| MembersTable | Emails never wrap, and there is no scroll wrapper.                 | `escapes-container` under long text, unbreakable, narrow, font 200%                |

Nobody wrote a hypothesis per component. The detectors know what broken looks like: text cut off by its box, an ellipsis with nowhere to read the rest, text over text, content poking out of its column, an image that failed with nothing in its place, a render that threw.

While building this example the gallery also caught two bugs that were not planted: the "fixed" button's `min-width: 128px` still poked out of a 120 px column (now `min(128px, 100%)`), and the breadcrumb links' hover color was 4.4:1 on the page background, just under AA.

## Chaos in CI

[`src/gallery.test.tsx`](./src/gallery.test.tsx) runs the same gallery in Chromium, Firefox and WebKit with Vitest browser mode:

- **fixed** must report `ok`: no findings, nothing unreached, under all 12 conditions;
- **buggy** must report exactly the planted findings, no more and no fewer;
- the same seed must render the same report;
- the Storybook stories in [`Button.stories.tsx`](./src/kiln/Button.stories.tsx) become cases through `fromStories(composeStories(...))`, with their slots inferred from the args.

The example bundles Inter, so text is measured with the same font on every machine. Browsers still draw it a fraction of a pixel wider or narrower, and can break a line elsewhere. So each planted bug has to break plainly, not by a hair: the test says so if one stops doing that in any of the three. The report is printed in the test output.
