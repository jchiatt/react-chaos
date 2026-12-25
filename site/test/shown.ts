import { expect, inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** `UPDATE_OUTPUTS=1 npm test` writes the outputs anew. */
    updateOutputs: boolean;
  }
}

interface Files {
  readFile(path: string): Promise<string>;
  writeFile(path: string, text: string): Promise<void>;
}

/**
 * The outputs in src/output/ are what the pages show. This holds one against
 * what the tool prints now. A pixel or a browser's version may differ from
 * one machine to the next; nothing else may.
 */
export async function shown(name: string, now: string, files: Files) {
  const path = `src/output/${name}`;
  const text = now.trimEnd() + '\n';
  if (inject('updateOutputs')) await files.writeFile(path, text);
  const loose = (output: string) =>
    output
      .replace(/\b\d+×\d+\b/g, 'N×N')
      .replace(/chromium \d+/g, 'chromium N');
  expect(loose(text)).toBe(loose(await files.readFile(path)));
}
