import text from './react-chaos-2-1-transcript.txt?raw';

export interface Scene {
  time: string;
  seconds: number;
  title: string;
  words: string;
}

/** The video's scenes, from the transcript that comes with it. */
export const scenes: Scene[] = text
  .split(/\n\s*\n/)
  .flatMap((block): Scene[] => {
    const match = /^(\d+):(\d\d)\s+(.+)\n([\s\S]+)$/.exec(block.trim());
    if (!match) return [];
    const [, minutes, seconds, title, words] = match as unknown as string[];
    return [
      {
        time: `${minutes}:${seconds}`,
        seconds: Number(minutes) * 60 + Number(seconds),
        title: title!,
        words: words!.replaceAll('\n', ' ').trim(),
      },
    ];
  });
if (scenes.length < 10) throw new Error('The transcript could not be read');
