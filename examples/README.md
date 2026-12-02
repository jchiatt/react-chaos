# Examples

Small apps that show react-chaos at work. Each one is its own project with its own `package.json`, runs react-chaos from this repository's `src/`, and works from a fresh clone with the commands in its README. They need Node 20.19 or later (on Node 22, 22.12 or later).

| Example                    | What it shows                                                                                                                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [storefront](./storefront) | A ceramics shop with two planted error-boundary bugs. A Chaos Lab panel measures the blast radius of every chaos site live in the browser (`runBlastRadius`, react-chaos 2.1+), and a Vitest test runs the same sweep headless in CI. Seeded chaos and fault replay. |

## Adding one

Copy the shape of `storefront`: alias `react-chaos` to `../../src/index.ts` and dedupe `react` and `react-dom` in `vite.config.ts` (two copies of React would break hooks), and point TypeScript's `paths` at the same file and at the example's own `@types/react`. Add its install, test and build to `.github/workflows/ci.yml`.
