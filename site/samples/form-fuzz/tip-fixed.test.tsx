import { useState } from 'react';
import { formatFormFuzz, fuzzForm, vitestDriver } from 'react-chaos/forms';
import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { z } from 'zod';

// #region schema
const schema = z.object({
  tip: z
    .string()
    .trim()
    .regex(/^\d{1,3}([.,]\d{1,2})?$/)
    .transform((text) => Number(text.replace(',', '.')))
    .refine((tip) => tip <= 100),
});
// #endregion schema

function TipForm({ onSend }: { onSend: (tip: unknown) => void }) {
  const [error, setError] = useState('');
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const result = schema.safeParse(Object.fromEntries(data));
        setError(result.success ? '' : 'Enter a tip from 0 to 100.');
        if (result.success) onSend(result.data);
      }}
    >
      <label htmlFor="tip">Tip</label>
      {/* #region input */}
      <input
        id="tip"
        name="tip"
        inputMode="decimal"
        aria-invalid={error !== ''}
        aria-describedby="tip-error"
      />
      {/* #endregion input */}
      <p id="tip-error">{error}</p>
      <button>Send</button>
    </form>
  );
}

test('the form agrees with its schema', async () => {
  const sent: unknown[] = [];
  let key = 0;
  const form = () => <TipForm key={key++} onSend={(tip) => sent.push(tip)} />;
  const screen = await render(form());
  const report = await fuzzForm({
    seed: 'tip',
    schema,
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    valid: { tip: '2' },
    sent: () => sent.at(-1), // what the form really sent
    reset: () => screen.rerender(form()),
  });
  expect(report.ok, formatFormFuzz(report)).toBe(true);
}, 120_000); // 2 minutes
