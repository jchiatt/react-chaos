export interface Scene {
  time: string;
  seconds: number;
  title: string;
  words: string;
}

/** A video's scenes, from the transcript that comes with it. */
export function scenesOf(transcript: string): Scene[] {
  const scenes = transcript.split(/\n\s*\n/).flatMap((block): Scene[] => {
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
  const times = transcript.match(/^\s*\d+:\d\d\b/gm) ?? [];
  if (!scenes.length || scenes.length !== times.length)
    throw new Error('The transcript could not be read');
  return scenes;
}
