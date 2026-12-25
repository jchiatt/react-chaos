import type { ConditionId } from './types';

/** The query parameters a replay link uses. */
export const GALLERY_SEED_KEY = 'gallery-seed';
export const GALLERY_CASE_KEY = 'gallery-case';
export const GALLERY_CONDITION_KEY = 'gallery-condition';

/** The query string that opens one cell alone in `<Gallery>`. */
export function replayQuery(
  seed: string,
  caseId: string,
  condition: ConditionId,
): string {
  const params = new URLSearchParams();
  params.set(GALLERY_SEED_KEY, seed);
  params.set(GALLERY_CASE_KEY, caseId);
  params.set(GALLERY_CONDITION_KEY, condition);
  return `?${params}`;
}

export interface GalleryReplay {
  seed: string | undefined;
  case: string | undefined;
  condition: ConditionId | undefined;
}

/** Reads a replay link (`?gallery-seed=…&gallery-case=…&gallery-condition=…`) from the URL. */
export function readGalleryReplayFromLocation(): GalleryReplay {
  if (typeof window === 'undefined')
    return { seed: undefined, case: undefined, condition: undefined };
  const params = new URLSearchParams(window.location.search);
  return {
    seed: params.get(GALLERY_SEED_KEY) ?? undefined,
    case: params.get(GALLERY_CASE_KEY) ?? undefined,
    condition:
      (params.get(GALLERY_CONDITION_KEY) as ConditionId | null) ?? undefined,
  };
}
