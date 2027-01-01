// Chaos in CI: the same gallery the page shows, headless in Chromium, Firefox
// and WebKit (Vitest browser mode), since a visitor may have any of them and
// each breaks lines and draws text in its own way. Fixed Kiln UI must survive every condition; buggy Kiln UI
// must break in exactly the planted ways, so any new breakage fails here in
// either mode, and so does a planted bug the detectors stop seeing.
import '@fontsource-variable/inter';
import './kiln/kiln.css';
import './page.css';
import axe from 'axe-core';
import { composeStories } from '@storybook/react';
import { beforeAll, describe, expect, test } from 'vitest';
import { formatGallery, fromStories, runGallery } from 'react-chaos/gallery';
import { cases, inMode } from './cases';
import { plantedBugs } from './planted';
import * as buttonStories from './kiln/Button.stories';

const SEED = 'kiln-ui';

beforeAll(async () => {
  // Measure with the bundled font, not whatever the machine falls back to.
  await document.fonts.load('600 15px "Inter Variable"');
  await document.fonts.load('400 15px "Inter Variable"');
});

describe('Kiln UI under hostile conditions', () => {
  test('fixed: nothing breaks under any condition', async () => {
    const report = await runGallery(cases, {
      seed: SEED,
      axe,
      wrap: inMode('fixed'),
    });
    console.info(formatGallery(report));
    expect(report.summary.unreached).toBe(0);
    expect(report.ok, formatGallery(report)).toBe(true);
  });

  test('buggy: exactly the planted findings, no more and no fewer', async () => {
    const report = await runGallery(cases, {
      seed: SEED,
      axe,
      wrap: inMode('buggy'),
    });
    console.info(formatGallery(report));
    expect(report.problems).toEqual([]);
    expect(report.summary.unreached).toBe(0);
    const found = report.findings
      .map((f) => `${f.case} × ${f.condition}: ${f.kind}`)
      .sort();
    const planted = plantedBugs
      .flatMap((bug) =>
        bug.findings.map((f) => `${bug.case} × ${f.condition}: ${f.kind}`),
      )
      .sort();
    expect(found, formatGallery(report)).toEqual(planted);
  });

  test('the same seed renders the same gallery', async () => {
    const only = { conditions: ['long-text', 'unbreakable', 'rtl'] as const };
    const a = await runGallery(cases, {
      seed: SEED,
      wrap: inMode('buggy'),
      ...only,
    });
    const b = await runGallery(cases, {
      seed: SEED,
      wrap: inMode('buggy'),
      ...only,
    });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  test('Storybook stories become cases through composeStories', async () => {
    const storyCases = fromStories(composeStories(buttonStories));
    // Story ids come from Storybook; slots are inferred from the args, and
    // width and skip come from the meta's parameters.chaos.gallery.
    expect(
      storyCases.map((c) => [c.id, c.name, c.text, c.width, c.skip]),
    ).toEqual([
      ['kiln-ui-button--primary', 'Primary', ['children'], 240, ['empty']],
      ['kiln-ui-button--secondary', 'Secondary', ['children'], 240, ['empty']],
    ]);
    const buggy = await runGallery(storyCases, {
      seed: SEED,
      conditions: ['long-text', 'narrow'],
      wrap: inMode('buggy'),
    });
    expect(
      buggy.findings.map((f) => `${f.case} × ${f.condition}: ${f.kind}`),
    ).toEqual([
      'kiln-ui-button--primary × long-text: clipped',
      'kiln-ui-button--primary × narrow: escapes-container',
      'kiln-ui-button--secondary × long-text: clipped',
      'kiln-ui-button--secondary × narrow: escapes-container',
    ]);
    const fixed = await runGallery(storyCases, {
      seed: SEED,
      wrap: inMode('fixed'),
    });
    expect(fixed.ok, formatGallery(fixed)).toBe(true);
  });
});
