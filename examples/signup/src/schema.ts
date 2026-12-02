import { z } from 'zod';
import type { Bug } from './bugs';

/**
 * The signup contract: what the server accepts. With a bug planted, the
 * contract itself is wrong (tip, website) or the form disagrees with it
 * (name, email).
 */
export function signupSchema(fixed: ReadonlySet<Bug>) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, 'Tell us your name.')
      .max(40, 'Names here top out at 40 characters.')
      // .trim() leaves zero-width spaces, so "\u200B" passed .min(1) until
      // form fuzz found it: insist on one visible character.
      .regex(/[^\s\u200B-\u200D\u2060\uFEFF]/u, 'Tell us your name.'),
    email: z.email({ error: 'Enter an email address like ann@example.com.' }),
    website: z.union([
      z.literal(''),
      fixed.has('website')
        ? z.url({
            protocol: /^https?$/,
            error: 'Enter a web address that starts with https://.',
          })
        : // Planted bug: z.url() accepts javascript:, data: and any other scheme.
          z.url({ error: 'Enter a web address.' }),
    ]),
    tip: fixed.has('tip')
      ? z
          .string()
          .trim()
          .regex(/^\d{1,3}([.,]\d{1,2})?$/, 'Enter an amount like 2 or 2.50.')
          .transform((text) => Number(text.replace(',', '.')))
          .refine((amount) => amount <= 100, 'Tips top out at $100.')
      : // Planted bug: Number("") is 0, so an empty tip passes as $0.
        z.coerce
          .number({ error: 'Enter a tip.' })
          .min(0, 'A tip cannot be negative.')
          .max(100, 'Tips top out at $100.'),
  });
}

export type Signup = z.output<ReturnType<typeof signupSchema>>;

/** What the form gates on before it submits. */
export function gateSchema(fixed: ReadonlySet<Bug>) {
  const contract = signupSchema(fixed);
  return fixed.has('email')
    ? contract
    : // Planted bug: a quick inline check, written once and never updated.
      contract.extend({
        email: z.string().regex(/^\S+@\S+$/, 'Enter your email.'),
      });
}

/** A valid signup as a person types it: the baseline every fuzz case changes one field of. */
export const VALID = {
  name: 'Ann Lee',
  email: 'ann@example.com',
  website: 'https://annlee.studio',
  tip: '2',
};
