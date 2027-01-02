// The last touches on the built files.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const site = 'https://reactchaos.dev';

const examples = {
  storefront: {
    guide: '/docs/blast-radius',
    name: 'Blast radius',
    about:
      'A small shop with two error boundaries in the wrong place, and the blast radius that finds them, live.',
  },
  'design-system': {
    guide: '/docs/disaster-gallery',
    name: 'Disaster Gallery',
    about:
      'Seven components with one bug each, rendered live under twelve conditions, with what broke outlined.',
  },
  signup: {
    guide: '/docs/form-fuzz',
    name: 'Form fuzz',
    about:
      'A signup form with four bugs, fuzzed live against its own schema in your browser.',
    // A file, because the examples' security policy takes no script in the page.
    script: '/signup-guide.js',
  },
};

/** Gives a built example its address, a description, and a way back to its guide. */
export function finishExample(name, folder) {
  const { guide, name: tool, about, script } = examples[name];
  const file = join(folder, 'index.html');
  const html = readFileSync(file, 'utf8');
  const head = `
    <meta name="description" content="${about}" />
    <link rel="canonical" href="${site}/examples/${name}" />
    <meta property="og:title" content="${/<title>(.*)<\/title>/.exec(html)[1]}" />
    <meta property="og:description" content="${about}" />
    <meta property="og:url" content="${site}/examples/${name}" />
    <meta property="og:image" content="${site}/share.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="stylesheet" href="/example.css" />
  </head>`;
  const bar = `<body>
    <nav class="react-chaos-back" aria-label="React Chaos">
      <a href="/">React Chaos</a>
      <a href="${guide}">Read the guide: ${tool}</a>
    </nav>${script ? `\n    <script src="${script}"></script>` : ''}`;
  const done = html.replace('</head>', head).replace('<body>', bar);
  if (!done.includes('react-chaos-back') || !done.includes('canonical'))
    throw new Error(`${file} has no <head> or <body> to finish`);
  writeFileSync(file, done);
}

/**
 * Writes each page's content security policy into it, with the hash of every
 * script the page holds. What a page cannot say itself, such as who may frame
 * it, is in vercel.json, and so is the examples' own policy.
 */
export function finishPages(dist) {
  const files = readdirSync(dist, { recursive: true }).filter(
    (file) => file.endsWith('.html') && !file.startsWith('examples'),
  );
  for (const file of files) {
    const path = join(dist, file);
    const html = readFileSync(path, 'utf8');
    const hashes = new Set(
      [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
        .filter(([, attributes, text]) => text && !/\bsrc=/.test(attributes))
        .map(
          ([, , text]) =>
            `'sha256-${createHash('sha256').update(text).digest('base64')}'`,
        ),
    );
    // Search is a WebAssembly program.
    if (html.includes('<site-search')) hashes.add("'wasm-unsafe-eval'");
    const policy = [
      `default-src 'self'`,
      `script-src 'self' ${[...hashes].join(' ')}`,
      `style-src 'self' 'unsafe-inline'`,
      `img-src 'self' data:`,
      `object-src 'none'`,
      `base-uri 'self'`,
      `form-action 'self'`,
    ].join('; ');
    const done = html.replace(
      /<meta charset="?utf-8"?\s*\/?>/i,
      (charset) =>
        `${charset}<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    );
    if (done === html) throw new Error(`${file} has no charset to start from`);
    writeFileSync(path, done);
  }
  console.log(`\n${files.length} pages have their security policy`);
}
