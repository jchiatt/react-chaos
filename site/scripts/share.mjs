// Draws public/share.png, the picture that comes with a shared link:
//   node scripts/share.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const font = (name) =>
  `url(data:font/woff2;base64,${readFileSync(at(`../src/fonts/${name}.woff2`)).toString('base64')})`;
const logo = readFileSync(at('../public/favicon.svg'), 'utf8').replace(
  /<style>[\s\S]*<\/style>/,
  '',
);
const up = '<circle cx="10" cy="10" r="6.5" fill="currentColor"/>';
const down =
  '<circle cx="10" cy="10" r="5.5" fill="none" stroke="currentColor" stroke-width="2.25"/>';
const broken =
  '<path d="m4.5 4.5 11 11m0-11-11 11" stroke="#b3200e" stroke-width="3.25"/>';
const row = (marks) =>
  `<div>${marks.map((mark) => `<svg viewBox="0 0 20 20">${mark}</svg>`).join('')}</div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<!doctype html><style>
  @font-face { font-family: Display; src: ${font('recursive-display')} }
  @font-face { font-family: Sans; src: ${font('recursive-sans')}; font-weight: 400 700 }
  body { margin: 0; padding: 64px 72px; box-sizing: border-box; height: 630px; display: grid;
    grid-template: 1fr auto / 1fr auto; background: #cbe2d1; color: #0e2417; --logo-face: #cbe2d1 }
  h1 { margin: 0; font: 900 92px/1.02 Display; letter-spacing: -0.02em; width: 760px }
  p { margin: 0; align-self: end; display: flex; align-items: center; gap: 20px; font: 900 40px/1 Display }
  p svg { width: 72px }
  small { align-self: center; justify-self: end; font: 500 28px/1 Sans }
  aside { display: grid; align-content: start; gap: 6px; padding-top: 12px }
  aside div { display: flex; gap: 6px }
  aside svg { width: 56px }
</style>
<h1>If the lyrics crash, should the music stop?</h1>
<aside>${row([down, up, up, up])}${row([up, down, up, broken])}${row([up, up, down, up])}${row([up, up, up, down])}</aside>
<p>${logo} React Chaos</p><small>reactchaos.dev</small>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: at('../public/share.png') });
await browser.close();
