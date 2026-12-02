# Storefront: measuring the blast radius

![The Chaos Lab docked beside the storefront, replaying the card-input fault: the card field shows its fallback while the Pay button below it stays clickable, and the matrix marks three violated faults](./chaos-lab.png)

Kiln is a small ceramics shop with a header, a product, reviews, a bag, a checkout and recommendations. Six of its parts are chaos sites (`avatar`, `product`, `reviews`, `cart-items`, `card-input` and `recommendations`), every part users care about is a `<SteadyState>` region, and two error-boundary mistakes are planted in it. react-chaos finds both without being told where they are.

It shows `runBlastRadius` from `react-chaos/experiment`, which ships in react-chaos 2.1 and later. [Measuring the blast radius](../../README.md#measuring-the-blast-radius) in the main README explains the API, the hypothesis and the report.

## Run it

You need Node 20.19 or later (on Node 22, 22.12 or later), the floor of Vite 8 and jsdom. From a fresh clone:

```sh
cd examples/storefront
npm ci
npm run dev     # open the printed URL
npm test        # the same sweep, headless, as CI runs it
npm run build   # type-check and build
```

The example runs react-chaos straight from `../../src`, so it needs nothing built or installed at the repository root.

## The Chaos Lab

The dark panel runs `runBlastRadius` from `react-chaos/experiment` in your browser, in a hidden container. It mounts the store once with chaos on and no faults to discover every site and region. Then, for each site, it mounts a fresh store, waits for it to settle with every region up, makes only that site fail, waits for it to settle again, and paints which regions survived. On a screen 900 px or wider it docks on the right and the store makes room.

- **Shape** says what a region did: **●** filled means it stayed up, **○** a ring means it went down. A ring without red is **down, expected**: the fault was inside the region, or a region it requires or sits inside went down. Hover a cell for the reason.
- **Red with ✗** marks a broken hypothesis: a red **●** stayed up when it should have gone down (`half-alive`), a red **○** went down when it should have stayed up (`spread`). Each row starts with ✓, ✗ or ? for its outcome (contained, violated or escaped, not reached), so the failed faults stand out even on a phone. A fault that escaped every boundary took the whole store down, and always fails.
- **Click a row** to open the store with exactly that fault (`?chaos-fault=card-input`). The lab collapses to a card that names the broken hypothesis and says where to look, and the page scrolls to the fallback. The last report is kept for the tab's session, per layout.
- **Buggy / Fixed boundaries** switches the layout (`?layout=fixed`) and keeps the fault or seed, so you can compare one failure under both.
- **Random chaos with a seed** rolls seeded failures as react-chaos always has (`?chaos=<seed>`).
- **Copy as text** copies the `formatBlastRadius` table.

## The planted bugs

Both live in [`src/Store.tsx`](./src/Store.tsx), behind `layout === 'buggy'`.

**1. One boundary around the whole sidebar (`spread`).** The order and the recommendations share a column, so they share a boundary. When the recommendations crash, the bag and the checkout disappear with them, and when the bag crashes the recommendations go too. The sweep reports `recommendations → cart` and `cart-items → recommendations`: each region went down from a fault outside it. The fix is a boundary each.

**2. A boundary around the card input alone (`half-alive`).** When the card field crashes, its fallback replaces only the field. The Pay button stays on screen and clickable: the half-working checkout from Brandon Dail's [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react). The region `pay` declares `requires={['card']}`, so the sweep reports `card-input → pay`. The fix is one boundary around the whole payment form.

Nobody wrote a hypothesis per fault. The sweep reads them from the tree: a region survives every fault outside it, and a region that requires another goes down with it.

## Chaos in CI

[`src/store.test.tsx`](./src/store.test.tsx) runs the same sweep in jsdom:

- **fixed** must contain every fault, so any new containment bug fails the build;
- **buggy** must break exactly the planted hypotheses, no more and no fewer.

Both list the sites they expect in `faults`, so a site that quietly stopped rendering would be reported unreached and fail too. The table is printed in the test output.
