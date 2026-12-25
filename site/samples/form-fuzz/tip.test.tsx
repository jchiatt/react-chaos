import { useState } from 'react';
import { formatFormFuzz, fuzzForm, vitestDriver } from 'react-chaos/forms';
import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { z } from 'zod';

const schema = z.object({ tip: z.coerce.number().min(0).max(100) });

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
      <input
        id="tip"
        name="tip"
        type="number"
        aria-invalid={error !== ''}
        aria-describedby="tip-error"
      />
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
