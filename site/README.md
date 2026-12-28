# reactchaos.dev

The website: the front page you can break, the guides, the three live examples and the releases. It is made of static files, with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build), and it runs react-chaos from `../src`.

You need Node.js 22.23.4 or newer, or Node 24.

```sh
cd site
npm ci
npm run dev          # the pages, without search and the examples
npm run build        # all of it, into dist/, as Vercel makes it
npm run preview      # dist/, with the headers of vercel.json
```

## Where things are

| Path                  | What it is                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| `src/pages/`          | The front page, the releases, the page for an address that is not there                                 |
| `src/gibbon/`         | The music player on the front page, and the experiment around it                                        |
| `src/content/docs/`   | The guides                                                                                              |
| `samples/`            | Every piece of code the guides show                                                                     |
| `src/output/`         | Every report the pages show, as the tools printed it                                                    |
| `scripts/`            | The build: the video, the examples, the security policy. Also the fonts and the share image, drawn once |
| `../CHANGELOG.md`     | The text of `/releases`                                                                                 |
| `src/data/video.json` | Where the release video is, and its size and hash. The build fetches it                                 |

## Tests

```sh
npx playwright install chromium
npm run typecheck
npm test             # the player, the site's components in the Disaster Gallery, the outputs, the samples
npm run build && npm run test:built   # every page: axe, links, 360 px, no JavaScript, what people do there
```

The samples of the guides are type-checked and run. Most of them fail on purpose, and the guide shows what they print. When a tool prints something else on purpose, run `npm run outputs`, read the difference, and commit it. Put new code for a guide in `samples/`, not in the guide.

## The video of a release

It is a file of the GitHub release, not of the repository. Put its release, address, size and SHA-256 in `src/data/video.json`, and its poster, captions and transcript in `public/video/` and `src/data/`. Upload the file to the GitHub release first, then build: a page is made once, so a video that arrives later needs another build (in Vercel, Redeploy). Without the file, the site is built all the same, and the page shows the transcript.
