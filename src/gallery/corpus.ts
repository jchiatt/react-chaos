import type { Random } from './random';

// Real strings that real interfaces receive. Each condition draws from one of
// these lists with the run's seed, so a seed always renders the same content.

/** Long labels, names and messages, several of them real translations. */
export const LONG = [
  'Speichern und schließen',
  'Änderungen am Benutzerprofil übernehmen',
  'Maximiliana Wolfeschlegelsteinhausenbergerdorff',
  'Tallenna muutokset ja palaa etusivulle',
  'Guardar alterações e voltar à página inicial',
  'Enregistrer les modifications et revenir au tableau de bord',
  'Unfortunately we could not process your payment because the card issuer declined the transaction',
  'Kiln Ceramics Cooperative, Wholesale Accounts Department',
] as const;

/** Strings with no break opportunity: a compound word, an email, a hash. */
export const UNBREAKABLE = [
  'Rechtsschutzversicherungsgesellschaftenvorstandsvorsitzender',
  'maximiliana.wolfeschlegelsteinhausen@kiln-ceramics.example',
  'a3f9c2e1b7d4058f6e2a9c1b3d5f7e9a0c2e4f6a8b1d3f5e7a9c0b2d4f6e8a1c',
] as const;

/** Emoji that are several code points but one glyph: ZWJ families, skin tones, flags. */
export const EMOJI = ['👨‍👩‍👧‍👦', '🏳️‍🌈', '👩🏽‍💻', '🇯🇵', '🧑🏿‍🤝‍🧑🏻', '❤️‍🔥'] as const;

/** Right-to-left text, some of it mixed with Latin (bidi). */
export const RTL = [
  'حفظ',
  'יעל כהן',
  'حفظ المسودة',
  'محمد عبد الرحمن',
  'שמירת שינויים בפרופיל',
  'تم حفظ التغييرات في Kiln',
  'הזמנה מספר 4182 נשלחה אל Ann',
  'تعذّر إتمام الدفع لأن البنك المُصدِر رفض البطاقة',
] as const;

/** An image URL that always fails to decode, with no network and no timing. */
export const BROKEN_IMAGE = 'data:image/png;base64,cmVhY3QtY2hhb3M=';

/** At least three times as long as `base` (and at least 12 characters), from `LONG`. */
export function longText(base: string, rng: Random): string {
  const target = Math.max(base.length * 3, 12);
  const fits = LONG.filter((text) => text.length >= target);
  if (fits.length) return rng.pick(fits);
  let text = rng.pick(LONG) as string;
  while (text.length < target) text += ` ${rng.pick(LONG)}`;
  return text;
}

export function unbreakable(rng: Random): string {
  return rng.pick(UNBREAKABLE);
}

/** `base` with two emoji sequences around it. */
export function withEmoji(base: string, rng: Random): string {
  const first = rng.pick(EMOJI);
  const second = rng.pick(EMOJI.filter((e) => e !== first));
  return base ? `${first} ${base} ${second}` : `${first}${second}`;
}

/** The right-to-left string closest in length to `base`. */
export function rtlText(base: string, rng: Random): string {
  const byDistance = [...RTL].sort(
    (a, b) =>
      Math.abs(a.length - base.length) - Math.abs(b.length - base.length),
  );
  return rng.pick(byDistance.slice(0, 2));
}

const ACCENTED: Record<string, string> = {
  a: 'ȧ', b: 'ƀ', c: 'ƈ', d: 'ḓ', e: 'ḗ', f: 'ƒ', g: 'ɠ', h: 'ħ', i: 'ī',
  j: 'ĵ', k: 'ķ', l: 'ŀ', m: 'ḿ', n: 'ƞ', o: 'ǿ', p: 'ƥ', q: 'ɋ', r: 'ř',
  s: 'ş', t: 'ŧ', u: 'ŭ', v: 'ṽ', w: 'ẇ', x: 'ẋ', y: 'ẏ', z: 'ẑ',
  A: 'Ȧ', B: 'Ɓ', C: 'Ƈ', D: 'Ḓ', E: 'Ḗ', F: 'Ƒ', G: 'Ɠ', H: 'Ħ', I: 'Ī',
  J: 'Ĵ', K: 'Ķ', L: 'Ŀ', M: 'Ḿ', N: 'Ƞ', O: 'Ǿ', P: 'Ƥ', Q: 'Ɋ', R: 'Ř',
  S: 'Ş', T: 'Ŧ', U: 'Ŭ', V: 'Ṽ', W: 'Ẇ', X: 'Ẋ', Y: 'Ẏ', Z: 'Ẑ',
}; // prettier-ignore

/**
 * Pseudo-localizes like the `pseudo-localization` package's "accented"
 * strategy: every letter accented and every vowel doubled, then bracketed so
 * a cut-off end shows. "Save draft" becomes "[Şȧȧṽḗḗ ḓřȧȧƒŧ]", about 40%
 * longer, which is how much longer a German translation often runs.
 */
export function pseudoLocalize(text: string): string {
  if (!text) return text;
  let out = '';
  for (const char of text) {
    const accented = ACCENTED[char];
    if (!accented) out += char;
    else out += /[aeiou]/i.test(char) ? accented + accented : accented;
  }
  return `[${out}]`;
}
