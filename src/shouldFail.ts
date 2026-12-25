export interface ShouldFailInput {
  /** Any string. The same seed replays the same failures; a new seed rerolls them. */
  seed: string;
  /** A stable name for the component or spot that may fail. */
  id: string;
  /** Chance of failure, from 0 (never) to 1 (always). */
  probability: number;
}

/**
 * Decides whether `id` fails under `seed`. Pure: the same input always gives
 * the same answer, so React's retries and StrictMode's double render agree.
 * Throws a `RangeError` when `probability` is not a number from 0 to 1.
 */
export function shouldFail({
  seed,
  id,
  probability,
}: ShouldFailInput): boolean {
  // `!(… && …)` also catches NaN, which every comparison rejects. The type is
  // not checked: from plain JavaScript, `probability="0.5"` has worked since 2.0.
  if (!(probability >= 0 && probability <= 1)) {
    throw new RangeError(
      `react-chaos: "${id}" needs probability 0 to 1 (or level 0 to 10), got ${probability}.`,
    );
  }
  if (probability === 0) return false;
  if (probability === 1) return true;
  return hash(`${seed}\u0000${id}`) / 2 ** 32 < probability;
}

/** 32-bit FNV-1a, then MurmurHash3's finalizer so similar ids spread evenly. */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
