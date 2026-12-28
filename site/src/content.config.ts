import { readFile } from 'node:fs/promises';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { releases } from './data/releases';

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  /** One entry for each section of CHANGELOG.md, newest first. */
  releases: defineCollection({
    schema: z.object({ version: z.string(), order: z.number() }),
    loader: {
      name: 'changelog',
      async load({ store, renderMarkdown, config }) {
        const file = new URL('../CHANGELOG.md', config.root);
        store.clear();
        // All releases are on one page, and two may have a heading of the same
        // words. The older one keeps the address that people have saved.
        const taken = new Set<string>();
        const own =
          (version: string) => (_: string, tag: string, id: string) => {
            const free = taken.has(id) ? `${id}-${version}` : id;
            taken.add(free);
            return `${tag} id="${free}"`;
          };
        const all = [...releases(await readFile(file, 'utf8')).entries()];
        for (const [order, { version, notes }] of all.reverse()) {
          const { html } = await renderMarkdown(notes);
          store.set({
            id: version,
            data: { version, order },
            body: notes,
            rendered: {
              html: html.replace(/(<h[1-6]) id="([^"]*)"/g, own(version)),
            },
          });
        }
      },
    },
  }),
};
