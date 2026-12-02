// react-chaos/gallery: render every component under hostile conditions and
// find what breaks, with no baseline image. Needs a real browser and react-dom.
export {
  defineCases,
  fromStories,
  inferSlots,
  type CaseSpec,
  type StoryLike,
  type StorySlots,
} from './cases';
export { CONDITIONS, type ConditionInfo } from './conditions';
export { formatGallery } from './format';
export { Gallery, type GalleryProps } from './Gallery';
export {
  readGalleryReplayFromLocation,
  replayQuery,
  type GalleryReplay,
} from './location';
export { pseudoLocalize } from './corpus';
export { runGallery } from './run';
export type {
  AxeLike,
  CellInfo,
  CellStatus,
  ConditionId,
  FindingKind,
  GalleryCase,
  GalleryCell,
  GalleryFinding,
  GalleryOptions,
  GalleryRect,
  GalleryReport,
} from './types';
