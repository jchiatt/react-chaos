// The site's own components, given what the Disaster Gallery gives everyone's.
import '../src/styles/tokens.css';
import '../src/styles/site.css';
import '../src/styles/gibbon.css';
import '../src/styles/matrix.css';
import '../src/styles/front.css';
import axe from 'axe-core';
import { beforeAll, expect, test } from 'vitest';
import { defineCase, formatGallery, runGallery } from 'react-chaos/gallery';
import { Outcome, Report } from '../src/gibbon/Experiment';
import { Fallback } from '../src/gibbon/Gibbon';
import { Friends, Lyrics, Play, Queue, Track } from '../src/gibbon/Parts';
import { friends, lyrics, queue } from '../src/gibbon/parts';

const FallbackOf = ({ says }: { says: string }) => (
  <Fallback says={says} error={new Error('boom')} />
);
const LyricsOf = ({ verse }: { verse: Array<{ text: string }> }) => (
  <Lyrics lines={verse.map(({ text }) => text)} line={1} />
);

// Half of this, the narrow condition, is a tile of the player on a phone 360 px wide.
const width = 592;
// The sizes are in rem, which follow the reader's browser and not the cell.
const skip = ['font-200' as const];

const cases = [
  defineCase(Track, {
    width,
    skip,
    base: { title: 'Everything Is Fine', artist: 'The Fallbacks', beat: 20 },
    text: ['title', 'artist'],
  }),
  defineCase(LyricsOf, {
    width,
    skip,
    id: 'lyrics',
    base: { verse: lyrics.map((text) => ({ text })) },
    data: ['verse'],
  }),
  defineCase(Queue, {
    width,
    skip,
    base: { tracks: queue },
    data: ['tracks'],
  }),
  defineCase(Friends, {
    width,
    skip,
    base: { people: friends },
    data: ['people'],
  }),
  defineCase(FallbackOf, {
    width,
    skip,
    id: 'fallback',
    base: { says: 'No lyrics right now.' },
    text: ['says'],
  }),
  defineCase(Play, {
    width,
    skip,
    base: { playing: false, onToggle: () => {} },
  }),
  defineCase(Outcome, {
    width,
    skip,
    id: 'outcome',
    base: {
      chaos: { faults: ['lyrics'] },
      failed: ['lyrics'],
      row: {
        track: 'broken',
        play: 'down',
        lyrics: 'down',
        queue: 'broken',
        friends: 'broken',
      },
    },
  }),
  defineCase(Report, {
    width,
    skip,
    id: 'report',
    base: {
      rows: {
        lyrics: {
          track: 'broken',
          play: 'down',
          lyrics: 'down',
          queue: 'broken',
          friends: 'broken',
        },
      },
      onFail: () => {},
    },
  }),
];

beforeAll(async () => {
  for (const font of ['Sans', 'Mono', 'Display'])
    await document.fonts.load(`16px "Recursive ${font}"`);
});

test.each(['light', 'dark'])('%s: nothing breaks', async (theme) => {
  document.documentElement.dataset.theme = theme;
  const report = await runGallery(cases, {
    seed: 'reactchaos.dev',
    axe,
    wrap: (node) => (
      <div
        className="g-region"
        style={{ container: 'report / inline-size', color: 'var(--ink)' }}
      >
        {node}
      </div>
    ),
  });
  expect(report.ok, formatGallery(report)).toBe(true);
});
