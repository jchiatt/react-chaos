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
        for (const [order, { version, notes }] of releases(
          await readFile(file, 'utf8'),
        ).entries())
          store.set({
            id: version,
            data: { version, order },
            body: notes,
            rendered: await renderMarkdown(notes),
          });
      },
    },
  }),
};
