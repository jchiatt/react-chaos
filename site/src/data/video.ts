import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { file, release } from './video.json';

export const source = `/video/${file}`;

/** Whether the build found the video (scripts/video.mjs). A page that has none does not promise one. */
export const hasVideo = existsSync(join(process.cwd(), 'public', source));

/** Whether this release is the one the video is about, and the video is here. */
export const isInVideo = (version: string) => hasVideo && version === release;
