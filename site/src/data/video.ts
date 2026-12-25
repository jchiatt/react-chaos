import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { file } from './video.json';

export const source = `/video/${file}`;

/** Whether the build found the video (scripts/video.mjs). A page that has none does not promise one. */
export const hasVideo = existsSync(join(process.cwd(), 'public', source));
