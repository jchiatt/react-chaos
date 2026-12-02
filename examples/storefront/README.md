# Storefront: measuring the blast radius

![The Chaos Lab over the storefront, replaying the card-input fault: the card field shows its fallback while the Pay button stays clickable, and the matrix marks three violations](./chaos-lab.png)

Kiln is a small ceramics shop with a header, a product, reviews, a bag, a checkout and recommendations. Every part is a chaos site, every part users care about is a `<SteadyState>` region, and two error-boundary mistakes are planted in it. react-chaos finds both without being told where they are.

## Run it

From a fresh clone:

```sh
cd examples/storefront
npm ci
npm run dev     # open the printed URL
npm test        # the same sweep, headless, as CI runs it
npm run build   # type-check and build
```

The example runs react-chaos straight from `../../src`, so it needs nothing built or installed at the repository root.

## The Chaos Lab

The dark panel runs `runBlastRadius` in your browser. It mounts the store again and again in a hidden container, once with chaos on and no faults to discover every site and region, then once per site with only that site failing, and paints which regions survived:

- **●** up, **○** down and allowed (the fault was inside it, or a region it requires went down), **red** a broken hypothesis.
- **Click a row** to open the store with exactly that fault (`?chaos-fault=card-input`), and see the failure for yourself.
- **Buggy / Fixed boundaries** switches the layout (`?layout=fixed`).
- **Random chaos with a seed** rolls seeded failures as react-chaos always has (`?chaos=<seed>`).
- **Copy as text** copies the `formatBlastRadius` table.

## The planted bugs

Both live in [`src/Store.tsx`](./src/Store.tsx), behind `layout === 'buggy'`.

**1. One boundary around the whole sidebar (`spread`).** The order and the recommendations share a column, so they share a boundary. When the recommendations crash, the bag and checkout disappear with them, and when the bag crashes the recommendations go too. The sweep reports `recommendations → cart` and `cart-items → recommendations`: each region went down from a fault outside it. The fix is a boundary each.

**2. A boundary around the card input alone (`half-alive`).** When the card field crashes, its fallback replaces only the field. The Pay button stays on screen and clickable: the half-working checkout from Brandon Dail's [Fault Tolerance](https://www.brandondail.com/posts/fault-tolerance-react). The region `pay` declares `requires={['card']}`, so the sweep reports `card-input → pay`. The fix is one boundary around the whole payment form.

Nobody wrote a hypothesis per fault. The sweep reads them from the tree: a region survives every fault outside it, and a region that requires another goes down with it.

## Chaos in CI

[`src/store.test.tsx`](./src/store.test.tsx) runs the same sweep in jsdom:

- **fixed** must contain every fault, so any new containment bug fails the build;
- **buggy** must break exactly the planted hypotheses, no more and no fewer.

Both list the sites they expect in `faults`, so a site that quietly stopped rendering would be reported unreached and fail too. The table is printed in the test output.
