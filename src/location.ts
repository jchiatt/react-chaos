/** The query parameter and localStorage key that hold a chaos seed. */
export const CHAOS_KEY = 'chaos';

/**
 * Reads a chaos seed from `?chaos=<seed>` in the URL, or else from
 * `localStorage.chaos`. Returns `undefined` when neither is set or there is
 * no browser, so `enabled={seed !== undefined}` turns chaos on only on request.
 */
export function readChaosSeedFromLocation(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const fromUrl = new URLSearchParams(window.location.search).get(CHAOS_KEY);
  if (fromUrl) return fromUrl;
  try {
    return window.localStorage.getItem(CHAOS_KEY) || undefined;
  } catch {
    return undefined; // storage can be blocked, e.g. in some private modes
  }
}
