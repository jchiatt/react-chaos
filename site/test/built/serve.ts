import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { chromium, type Browser, type BrowserContextOptions } from 'playwright';

let server: ChildProcess;
let browser: Browser;
export let site = '';

/** Serves dist/ with the headers of vercel.json, and opens a browser. */
export async function start() {
  server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(server.stdout!, 'data');
  site = String(line).trim().replace(/\/$/, '');
  browser = await chromium.launch();
}

export async function stop() {
  await browser?.close();
  server?.kill();
}

/** A page that keeps what went wrong on it: errors, refused content, requests to somebody else. */
export async function open(path: string, options: BrowserContextOptions = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const wrong: string[] = [];
  page.on('pageerror', (error) => wrong.push(`error: ${error.message}`));
  page.on('console', (message) => {
    // Chaos is what the front page is for, and React reports what a boundary caught.
    if (message.type() === 'error' && !message.text().includes('ChaosError'))
      wrong.push(`console: ${message.text()}`);
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(site) && !/^(data|blob):/.test(url))
      wrong.push(`a request to ${url}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && response.url() !== site + path)
      wrong.push(`${response.status()} for ${response.url()}`);
  });
  const response = await page.goto(site + path, { waitUntil: 'load' });
  return {
    page,
    wrong,
    status: response!.status(),
    headers: response!.headers(),
    close: () => context.close(),
  };
}
