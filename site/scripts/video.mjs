// Fetches the videos of the releases into public/video/. They are not in git:
// each is a file of its GitHub release. The site is built without one that is
// not there, and that release's page shows the transcript alone.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const videos = JSON.parse(readFileSync(at('../src/data/videos.json'), 'utf8'));

/** Throws when the bytes are not the video the page is about. */
function check(video, bytes, from) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== video.bytes || sha256 !== video.sha256)
    throw new Error(
      `${from} is not the file named in src/data/videos.json: ${bytes.length} bytes, sha256 ${sha256}`,
    );
}

export const fetchVideos = () => Promise.all(videos.map(fetchVideo));

async function fetchVideo(video) {
  const file = at(`../public/video/${video.file}`);
  if (existsSync(file)) {
    check(video, readFileSync(file), file);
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
        check(video, bytes, video.url);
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
  console.warn(
    `video: no ${video.file}, so the page of ${video.release} shows the transcript alone (${why})`,
  );
}
