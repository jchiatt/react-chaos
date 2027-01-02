import { useState } from 'react';
import {
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
} from '@headlessui/react';
import { formatFormFuzz, fuzzForm, vitestDriver } from 'react-chaos/forms';
import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { z } from 'zod';

const schema = z.object({
  name: z
    .string()
    .trim()
    .max(80)
    .regex(/[\p{L}\p{N}]/u),
  plan: z.enum(['free', 'team']),
});

function JoinForm({ onSend }: { onSend: (member: unknown) => void }) {
  const [plan, setPlan] = useState<string | null>(null);
  const [error, setError] = useState('');
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const name = new FormData(event.currentTarget).get('name');
        const result = schema.safeParse({ name, plan });
        setError(result.success ? '' : 'Enter a name and choose a plan.');
        if (result.success) onSend(result.data);
      }}
    >
      <label htmlFor="name">Name</label>
      <input
        id="name"
        name="name"
        aria-invalid={error !== ''}
        aria-describedby="error"
      />
      <Listbox value={plan} onChange={setPlan}>
        <ListboxButton>{plan ?? 'Choose a plan'}</ListboxButton>
        <ListboxOptions>
          <ListboxOption value="free">Free</ListboxOption>
          <ListboxOption value="team">Team</ListboxOption>
        </ListboxOptions>
      </Listbox>
      <p id="error">{error}</p>
      <button>Join</button>
    </form>
  );
}

test('a dropdown chosen by hand', async () => {
  const sent: unknown[] = [];
  let key = 0;
  const form = () => <JoinForm key={key++} onSend={(m) => sent.push(m)} />;
  const screen = await render(form());
  const report = await fuzzForm({
    seed: 'join',
    schema,
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    sent: () => sent.at(-1),
    // #region by-hand
    valid: { name: 'Ann Lee', plan: 'team' },
    ignore: ['plan'],
    reset: async () => {
      await screen.rerender(form());
      await screen.getByRole('button', { name: 'Choose a plan' }).click();
      await screen.getByRole('option', { name: 'Team' }).click();
    },
    // #endregion by-hand
  });
  expect(report.ok, formatFormFuzz(report)).toBe(true);
}, 120_000);
