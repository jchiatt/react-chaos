// Fetches the release video into public/video/. It is not in git: it is a
// file of the GitHub release. Until that exists the site is built without it,
// and the page shows the transcript alone.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const video = JSON.parse(readFileSync(at('../src/data/video.json'), 'utf8'));
const file = at(`../public/video/${video.file}`);

/** Throws when the bytes are not the video this page is about. */
function check(bytes, from) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== video.bytes || sha256 !== video.sha256)
    throw new Error(
      `${from} is not the file named in src/data/video.json: ${bytes.length} bytes, sha256 ${sha256}`,
    );
}

export async function fetchVideo() {
  if (existsSync(file)) {
    check(readFileSync(file), file);
    return console.log(`video: ${video.file} is here`);
  }
  let why;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const answer = await fetch(video.url, {
        signal: AbortSignal.timeout(120_000),
      });
      why = `${answer.status} from ${video.url}`;
      if (answer.ok) {
        const bytes = Buffer.from(await answer.arrayBuffer());
        check(bytes, video.url);
        mkdirSync(at('../public/video'), { recursive: true });
        writeFileSync(file, bytes);
        return console.log(`video: ${video.file}, ${bytes.length} bytes`);
      }
      if (answer.status === 404) break;
    } catch (error) {
      if (/is not the file named/.test(error.message)) throw error;
      why = String(error.cause ?? error);
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
  console.warn(`video: none, so the page shows the transcript alone (${why})`);
}
