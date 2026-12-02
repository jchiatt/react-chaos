/** The query parameter and localStorage key that hold a chaos seed. */
export const CHAOS_KEY = 'chaos';

/**
 * Reads a chaos seed from `?chaos=<seed>` in the URL, or else from
 * `localStorage.chaos`. Returns `undefined` when neither is set or there is
 * no browser, so `enabled={seed !== undefined}` turns chaos on only on request.
 * An empty value is a seed like any other: `?chaos=` turns chaos on with the
 * seed `''`, and wins over `localStorage` as any URL value does.
 */
export function readChaosSeedFromLocation(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const fromUrl = new URLSearchParams(window.location.search).get(CHAOS_KEY);
  if (fromUrl !== null) return fromUrl;
  try {
    return window.localStorage.getItem(CHAOS_KEY) ?? undefined;
  } catch {
    return undefined; // storage can be blocked, e.g. in some private modes
  }
}

/** The query parameter that holds a targeted fault, repeatable. */
export const CHAOS_FAULT_KEY = 'chaos-fault';

/**
 * Reads targeted faults from `?chaos-fault=<id>` in the URL, which may repeat,
 * for `<ChaosProvider faults>`. Each blast-radius row's `replay` is such a
 * query string. Returns `undefined` when there is none or there is no browser.
 */
export function readChaosFaultsFromLocation(): string[] | undefined {
  if (typeof window === 'undefined') return undefined;
  const faults = new URLSearchParams(window.location.search).getAll(
    CHAOS_FAULT_KEY,
  );
  return faults.length ? faults : undefined;
}
