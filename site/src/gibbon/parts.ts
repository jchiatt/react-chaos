/** The parts of the player that can be made to fail. */
export const SITES = ['track', 'lyrics', 'queue', 'friends'] as const;
export type Site = (typeof SITES)[number];

/** The parts a listener cares about. Play is no use without a track, so it requires one. */
export const REGIONS = ['track', 'play', 'lyrics', 'queue', 'friends'] as const;
export type Region = (typeof REGIONS)[number];
export const REQUIRES: Partial<Record<Region, Region>> = { play: 'track' };

/** Where the error boundaries sit. */
export type Boundaries = 'feature' | 'part' | 'app';
export const BOUNDARIES: Record<Boundaries, string> = {
  feature: 'One per feature',
  part: 'One per part',
  app: 'One for everything',
};

/** Each part's chance of failing under a seed. */
export const PROBABILITY = 0.25;

export const lyrics = [
  'Up all night on the render side,',
  'you threw an error I couldn’t hide.',
  'Somebody put a wall between,',
  'so only your corner left the screen.',
];

export const queue = [
  { title: 'Unmounted, Not Unloved', artist: 'Strict Mode' },
  { title: 'Second Render', artist: 'The Twice' },
  { title: 'Lazy Import', artist: 'Suspense' },
];

export const friends = [
  { name: 'Mika', song: 'Second Render' },
  { name: 'Tomás', song: 'Lazy Import' },
  { name: 'June', song: 'Everything Is Fine' },
];
