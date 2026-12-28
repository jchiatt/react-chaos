import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { scenesOf } from './transcript';
import videos from './videos.json';

const transcripts = import.meta.glob<string>('./*-transcript.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The video of a release, if it has one: an entry of videos.json, and the files named after it. */
export function videoOf(version: string) {
  const video = videos.find(({ release }) => release === version);
  if (!video) return undefined;
  const name = video.file.replace(/\.mp4$/, '');
  const transcript = transcripts[`./${name}-transcript.txt`];
  if (!transcript) throw new Error(`${video.file} has no transcript`);
  const source = `/video/${video.file}`;
  return {
    ...video,
    source,
    poster: `/video/${name}-poster.jpg`,
    captions: `/video/${name}.en.vtt`,
    scenes: scenesOf(transcript),
    /** Whether the build found it (scripts/video.mjs). A page that has none does not promise one. */
    here: existsSync(join(process.cwd(), 'public', source)),
  };
}

export type Video = NonNullable<ReturnType<typeof videoOf>>;
