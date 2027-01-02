import { formatFormFuzz, fuzzForm, vitestDriver } from 'react-chaos/forms';
import { expect, test, vi } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { MemberRow } from './api';
import { JoinPage, schema } from './JoinPage';

// Nothing leaves the test. What the page sends is kept, under the schema's names.
const sent = vi.hoisted(() => [] as unknown[]);
vi.mock('./api', () => ({
  saveMember: async (row: MemberRow) => {
    sent.push({
      name: row.full_name,
      plan: row.plan_id,
      terms: row.accepted_terms,
    });
  },
}));

test('the page agrees with its schema', async () => {
  let key = 0;
  const page = () => <JoinPage key={key++} />;
  const screen = await render(page());
  const report = await fuzzForm({
    seed: 'join',
    schema,
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    valid: { name: 'Ann Lee', plan: 'team', terms: true },
    fields: { plan: 'select' }, // the dropdown has no name
    sent: () => sent.at(-1),
    reset: () => screen.rerender(page()),
  });
  expect(report.ok, formatFormFuzz(report)).toBe(true);
}, 120_000);
