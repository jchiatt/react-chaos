import { expect, test } from 'vitest';
import { commands, server } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import {
  formatFormFuzz,
  vitestDriver,
  type FormFuzzReport,
} from 'react-chaos/forms';
import { ALL_BUGS, type Bug } from './bugs';
import { fuzzSignup, PLANTED } from './fuzz';
import type { Signup } from './schema';
import { SignupForm } from './SignupForm';

// Runs in Chromium and Firefox (see vite.config.ts), with Playwright typing
// into the real inputs.
async function fuzz(fixed: ReadonlySet<Bug>): Promise<FormFuzzReport> {
  const sent: Signup[] = [];
  const onSubmit = (signup: Signup) => sent.push(signup);
  let key = 0;
  const screen = await render(
    <SignupForm key={key} fixed={fixed} onSubmit={onSubmit} />,
  );
  const report = await fuzzSignup(fixed, {
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    // A new key remounts the form, so no state carries over between cases.
    reset: () =>
      screen.rerender(
        <SignupForm key={++key} fixed={fixed} onSubmit={onSubmit} />,
      ),
    sent: () => sent.at(-1),
  });
  console.log(formatFormFuzz(report));
  return report;
}

test('the fixed form agrees with its schema on every case', async () => {
  const report = await fuzz(new Set(ALL_BUGS));
  expect(report.problems).toEqual([]);
  expect(report.causes.map((c) => c.cause)).toEqual([]);
  expect(report.ok, formatFormFuzz(report)).toBe(true);
});

test('the buggy form shows exactly the planted bugs', async () => {
  const report = await fuzz(new Set());
  expect(report.problems).toEqual([]);
  expect(report.unreached).toEqual([]);
  expect(report.causes.map((c) => c.cause).sort()).toEqual(
    ALL_BUGS.flatMap((bug) => PLANTED[bug]).sort(),
  );

  const cases = (cause: string) =>
    report.causes.find((c) => c.cause === cause)!.cases;
  // The headline cases from the research, by browser.
  if (server.browser === 'chromium') {
    expect(report.cases.find((c) => c.id === 'tip/locale-comma')).toMatchObject(
      {
        dom: '15',
        sent: 15,
      },
    );
  } else {
    expect(report.cases.find((c) => c.id === 'tip/locale-comma')).toMatchObject(
      {
        dom: '',
        sent: 0,
      },
    );
  }
  expect(cases(PLANTED.tip[0]!)).toContain('tip/locale-comma');
  expect(cases(PLANTED.tip[1]!)).toContain('tip/empty-number');
  expect(cases(PLANTED.name[1]!)).toContain('name/maxlength-zwj');
  expect(cases(PLANTED.website[0]!)).toEqual(
    expect.arrayContaining([
      'website/scheme-javascript',
      'website/scheme-data',
    ]),
  );
  expect(cases(PLANTED.email[0]!)).toContain('email/no-tld');
  // Shrinking found the part of the input that matters.
  const script = report.causes.find((c) => c.cause === PLANTED.website[0])!;
  expect(script.example.minimal ?? script.example.input).toMatch(
    /^(javascript|data):?/i,
  );
});
