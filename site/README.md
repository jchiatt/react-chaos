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

| Path                   | What it is                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/pages/`           | The front page, the releases, the page for an address that is not there                                  |
| `src/gibbon/`          | The music player on the front page, and the experiment around it                                         |
| `src/content/docs/`    | The guides                                                                                               |
| `samples/`             | Every piece of code the guides show                                                                      |
| `src/output/`          | Every report the pages show, as the tools printed it. `2.4.0/` is from that version on npm, and stays    |
| `scripts/`             | The build: the videos, the examples, the security policy. Also the fonts and the share image, drawn once |
| `../CHANGELOG.md`      | The text of `/releases`                                                                                  |
| `src/data/videos.json` | Where the video of each release is, its size and hash, and its caption. The build fetches them           |

## Tests

```sh
npx playwright install chromium
npm run typecheck
npm test             # the player, the site's components in the Disaster Gallery, the outputs, the samples
npm run build && npm run test:built   # every page: axe, links, 360 px, no JavaScript, what people do there
```

The samples of the guides are type-checked and run. Most of them fail on purpose, and the guide shows what they print. When a tool prints something else on purpose, run `npm run outputs`, read the difference, and commit it. The report in the guide on old tabs comes from the built site: `npm run build && UPDATE_OUTPUTS=1 npm run test:built`. Put new code for a guide in `samples/`, not in the guide.

## The video of a release

A new release first needs a page of its own in `src/pages/releases/`, and its line in `announced` in `src/data/releases.ts`. The page shows the video.

The video is a file of the GitHub release, not of the repository. To add one, called `NAME.mp4`:

1. Upload it to the GitHub release first. A page is made once, so a video that arrives later needs another build (in Vercel, Redeploy).
2. Add an entry to `src/data/videos.json`: the release, the address, size and SHA-256 of the file, its caption, and its length in figures and in words.
3. Add `NAME-poster.jpg` and `NAME.en.vtt` to `public/video/`, and `NAME-transcript.txt` to `src/data/`. In the transcript each scene starts with its time and its title on one line, as in the ones that are there.

The release's page, made with `src/layouts/Release.astro`, then shows it after its first paragraph, and `/releases` points to it.

If the build cannot fetch a video, the site is built all the same: that release's page shows the transcript, and `/releases` promises no video of it. The other videos stay. If the file is not the one its entry names, the build stops.
