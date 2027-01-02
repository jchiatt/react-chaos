export interface Release {
  version: string;
  /** Markdown, without the release's own heading. */
  notes: string;
}

/** The sections of CHANGELOG.md, newest first. */
export function releases(changelog: string): Release[] {
  const [, ...sections] = changelog.split(/^## (?=\d+\.\d+\.\d+$)/m);
  if (!sections.length) throw new Error('CHANGELOG.md has no release');
  return sections.map((section) => {
    const [version, ...lines] = section.split('\n');
    const notes = lines
      .join('\n')
      // The changelog's last line is about the file, not about its last release.
      .replace(/^Older versions are on .*$/m, '')
      .trim();
    return { version: version!, notes };
  });
}

/** Releases with a page of their own. */
export const announced: Record<string, string> = {
  '2.7.0': '/releases/2.7',
  '2.6.0': '/releases/2.6',
  '2.5.0': '/releases/2.5',
  '2.4.0': '/releases/2.4',
  '2.3.0': '/releases/2.3',
  '2.2.0': '/releases/2.2',
  '2.1.0': '/releases/2.1',
};
