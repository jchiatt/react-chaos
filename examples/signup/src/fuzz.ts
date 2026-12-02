import { fuzzForm, type FormFuzzOptions } from 'react-chaos/forms';
import type { Bug } from './bugs';
import { signupSchema, VALID } from './schema';

export const SEED = 'kiln-club';

/**
 * Fuzzes the signup form against its contract. The Vitest test passes the
 * Playwright driver; the Fuzz Lab passes the in-page driver.
 */
export function fuzzSignup(
  fixed: ReadonlySet<Bug>,
  options: Pick<
    FormFuzzOptions,
    'driver' | 'form' | 'reset' | 'sent' | 'onCase' | 'only' | 'shrink'
  >,
) {
  return fuzzForm({
    seed: SEED,
    schema: signupSchema(fixed),
    valid: VALID,
    ...options,
  });
}

/** The causes each planted bug must produce: no more, no fewer. */
export const PLANTED: Record<Bug, string[]> = {
  tip: [
    'tip: the number input rewrites what it cannot read',
    'tip: the schema accepts a blank input as a number',
  ],
  name: [
    'name: maxlength=20 cuts text the schema allows',
    'name: maxlength=20 splits characters',
  ],
  website: ['website: the schema accepts a URL that runs script'],
  email: [
    'email: the form submits values the schema refuses',
    'email: its error is not announced',
  ],
};
