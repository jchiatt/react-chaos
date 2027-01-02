import { useState } from 'react';
import * as Select from '@radix-ui/react-select';
import { z } from 'zod';
import { saveMember } from './api';

export const schema = z.object({
  name: z
    .string()
    .trim()
    .max(80)
    .regex(/[\p{L}\p{N}]/u, 'Enter your name.'),
  plan: z.enum(['free', 'team'], 'Choose a plan.'),
  terms: z.literal(true, 'Accept the terms to join.'),
});

type Errors = Partial<Record<string, string>>;
const mark = (name: string, errors: Errors) => ({
  'aria-invalid': name in errors,
  'aria-describedby': `${name}-error`,
});

export function JoinPage() {
  const [plan, setPlan] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const result = schema.safeParse({
          name: data.get('name'),
          plan,
          terms: data.has('terms'),
        });
        const issues = result.error?.issues ?? [];
        setErrors(
          Object.fromEntries(issues.map((i) => [i.path[0], i.message])),
        );
        if (!result.success) return;
        const { name, terms } = result.data;
        saveMember({ full_name: name, plan_id: plan, accepted_terms: terms });
      }}
    >
      <label htmlFor="name">Name</label>
      <input id="name" name="name" {...mark('name', errors)} />
      <p id="name-error">{errors.name}</p>

      <Select.Root value={plan} onValueChange={setPlan}>
        <Select.Trigger aria-label="Plan" {...mark('plan', errors)}>
          <Select.Value placeholder="Choose a plan" />
        </Select.Trigger>
        <Select.Portal>
          <Select.Content>
            <Select.Item value="free">
              <Select.ItemText>Free</Select.ItemText>
            </Select.Item>
            <Select.Item value="team">
              <Select.ItemText>Team</Select.ItemText>
            </Select.Item>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
      <p id="plan-error">{errors.plan}</p>

      <label>
        <input type="checkbox" name="terms" {...mark('terms', errors)} />I
        accept the terms
      </label>
      <p id="terms-error">{errors.terms}</p>
      <button>Join</button>
    </form>
  );
}
