// What the gallery and form fuzz print about their two examples, as the pages show it.
import '@fontsource-variable/inter';
import '../../examples/design-system/src/kiln/kiln.css';
import '../../examples/design-system/src/page.css';
import axe from 'axe-core';
import { expect, test } from 'vitest';
import { commands } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { formatFormFuzz, vitestDriver } from 'react-chaos/forms';
import { formatGallery, runGallery } from 'react-chaos/gallery';
import { cases, inMode } from '../../examples/design-system/src/cases';
import { fuzzSignup } from '../../examples/signup/src/fuzz';
import type { Signup } from '../../examples/signup/src/schema';
import { SignupForm } from '../../examples/signup/src/SignupForm';
import { shown } from './shown';

test('the design system with its seven bugs', async () => {
  await document.fonts.load('600 15px "Inter Variable"');
  await document.fonts.load('400 15px "Inter Variable"');
  const report = await runGallery(cases, {
    seed: 'kiln-ui',
    axe,
    wrap: inMode('buggy'),
  });
  expect(report.problems).toEqual([]);
  await shown('gallery.txt', formatGallery(report), commands);
  const { conditions } = report;
  const grid = report.cases.map(({ id }) => ({
    id,
    cells: report.cells
      .filter((cell) => cell.case === id)
      .map((cell) => ({
        status: cell.status,
        own: cell.findings.filter((finding) => !finding.inBase).length,
      })),
  }));
  await shown(
    'gallery.json',
    JSON.stringify({ summary: report.summary, conditions, grid }, null, 2),
    commands,
  );
});

test('the signup form with its four bugs', async () => {
  const none = new Set<never>();
  const sent: Signup[] = [];
  let key = 0;
  const form = () => (
    <SignupForm key={key} fixed={none} onSubmit={(s) => sent.push(s)} />
  );
  const screen = await render(form());
  const report = await fuzzSignup(none, {
    driver: vitestDriver(commands),
    form: () => screen.container.querySelector('form'),
    reset: () => {
      key++;
      return screen.rerender(form());
    },
    sent: () => sent.at(-1),
  });
  expect(report.problems).toEqual([]);
  await shown('signup.txt', formatFormFuzz(report), commands);
  const {
    input,
    dom,
    schema,
    sent: shipped,
  } = report.cases.find((one) => one.id === 'tip/locale-comma')!;
  await shown(
    'tip.json',
    JSON.stringify(
      { typed: input, held: dom, parsed: schema.dom.output, sent: shipped },
      null,
      2,
    ),
    commands,
  );
});
