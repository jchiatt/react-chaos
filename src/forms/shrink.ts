/**
 * Deletes characters from `input` while `reproduces` still holds, trying
 * halves first, then quarters, down to single characters. Works on code
 * points, so no candidate holds half a surrogate pair a keyboard could not
 * type. Stops after `steps` calls to `reproduces`.
 */
export async function shrinkInput(
  input: string,
  reproduces: (candidate: string) => Promise<boolean>,
  steps: number,
): Promise<{ minimal: string; steps: number }> {
  let chars = Array.from(input);
  let used = 0;
  for (let size = chars.length >> 1 || 1; size >= 1; size = size >> 1) {
    for (let start = 0; start < chars.length && chars.length > 1;) {
      if (used >= steps) return { minimal: chars.join(''), steps: used };
      const candidate = [
        ...chars.slice(0, start),
        ...chars.slice(start + size),
      ];
      used++;
      if (await reproduces(candidate.join(''))) chars = candidate;
      else start += size;
    }
  }
  return { minimal: chars.join(''), steps: used };
}
