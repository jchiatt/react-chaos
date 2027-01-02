import { useState } from 'react';
import { Select } from '@base-ui/react/select';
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
    .regex(/[\p{L}\p{N}]/u, 'Enter your name.'),
  plan: z.enum(['free', 'team'], 'Choose a plan.'),
});

type Errors = Partial<Record<string, string>>;
const mark = (name: string, errors: Errors) => ({
  'aria-invalid': name in errors,
  'aria-describedby': `${name}-error`,
});

function JoinForm({ onSend }: { onSend: (member: unknown) => void }) {
  const [errors, setErrors] = useState<Errors>({});
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const result = schema.safeParse(Object.fromEntries(data));
        const issues = result.error?.issues ?? [];
        setErrors(
          Object.fromEntries(issues.map((i) => [i.path[0], i.message])),
        );
        if (result.success) onSend(result.data);
      }}
    >
      <label htmlFor="name">Name</label>
      <input id="name" name="name" {...mark('name', errors)} />
      <p id="name-error">{errors.name}</p>
      {/* #region dropdown */}
      <Select.Root name="plan">
        <Select.Trigger aria-label="Plan" {...mark('plan', errors)}>
          <Select.Value placeholder="Choose a plan" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner>
            <Select.Popup>
              <Select.Item value="free">Free</Select.Item>
              <Select.Item value="team">Team</Select.Item>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
      {/* #endregion dropdown */}
      <p id="plan-error">{errors.plan}</p>
      <button>Join</button>
    </form>
  );
}

test('a dropdown that keeps its value out of sight', async () => {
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
    reset: () => screen.rerender(form()),
    // #region fields
    valid: { name: 'Ann Lee', plan: 'team' },
    fields: { plan: '[role="combobox"]' }, // the button that opens the list
    // #endregion fields
  });
  expect(report.ok, formatFormFuzz(report)).toBe(true);
}, 120_000);
