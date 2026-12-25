// Serves dist/ the way Vercel does with vercel.json: its redirects, its
// headers, addresses without .html, and parts of a file for the video.
//   node scripts/serve.mjs [--port 4321]
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const { values } = parseArgs({
  options: { port: { type: 'string', default: process.env.PORT ?? '4321' } },
});
const vercel = JSON.parse(readFileSync(at('../vercel.json'), 'utf8'));
const matches = (source, path) => new RegExp(`^${source}$`).test(path);
const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

const isFile = (path) =>
  statSync(path, { throwIfNoEntry: false })?.isFile() ? path : undefined;

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://site');
  const path = decodeURIComponent(url.pathname);
  const redirect = vercel.redirects.find((one) => matches(one.source, path));
  const slash = path.length > 1 && path.endsWith('/');
  if (redirect || slash) {
    const to = redirect?.destination ?? path.replace(/\/+$/, '');
    response.writeHead(redirect?.permanent === false ? 307 : 308, {
      location: to + url.search,
    });
    return response.end();
  }
  for (const { source, headers } of vercel.headers)
    if (matches(source, path))
      for (const { key, value } of headers) response.setHeader(key, value);

  const wanted = join(at('../dist'), normalize(path));
  const found =
    isFile(wanted) ??
    isFile(`${wanted}.html`) ??
    isFile(join(wanted, 'index.html'));
  const file = found ?? at('../dist/404.html');
  const { size } = statSync(file);
  response.setHeader(
    'content-type',
    types[extname(file)] ?? 'application/octet-stream',
  );
  response.setHeader('accept-ranges', 'bytes');
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (range)
    response.setHeader('content-range', `bytes ${start}-${end}/${size}`);
  response.setHeader('content-length', end - start + 1);
  response.writeHead(found ? (range ? 206 : 200) : 404);
  if (request.method === 'HEAD') return response.end();
  createReadStream(file, { start, end }).pipe(response);
});
server.listen(Number(values.port), () =>
  console.log(`http://localhost:${server.address().port}/`),
);
