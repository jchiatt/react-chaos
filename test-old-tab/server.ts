import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
};

/** Serves the build in `folder` as a host of single-page apps does, and `pages` by path. */
export async function serve(folder: string, pages: Record<string, string>) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://localhost');
    const file = join(folder, pathname);
    const type = TYPES[extname(pathname)];
    if (pathname === '/strict')
      response.setHeader('x-content-type-options', 'nosniff');
    if (pages[pathname] !== undefined) {
      response.setHeader('access-control-allow-origin', '*');
      response.setHeader('content-type', type ?? 'text/html');
      // The start of the page comes at once, and the rest when the cookie says.
      const [, wait] =
        /rest-after=(\d+)/.exec(request.headers.cookie ?? '') ?? [];
      if (wait)
        response.write('<!doctype html><title>App</title>'.padEnd(4096));
      setTimeout(() => response.end(pages[pathname]), Number(wait ?? 0));
    } else if (pathname.startsWith('/many/')) {
      response.setHeader('content-type', 'text/javascript');
      response.end('export const here = true;');
    } else if (type && existsSync(file)) {
      response.setHeader('content-type', type);
      response.setHeader(
        'cache-control',
        'public, max-age=31536000, immutable',
      );
      response.end(readFileSync(file));
    } else {
      response.setHeader('content-type', 'text/html');
      response.end(readFileSync(join(folder, 'index.html')));
    }
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
