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
        // The changelog may already have the next version, before its release.
        const { version } = JSON.parse(
          await readFile(new URL('../package.json', config.root), 'utf8'),
        ) as { version: string };
        const sections = releases(await readFile(file, 'utf8'));
        const newest = sections.findIndex((part) => part.version === version);
        const all = [...sections.slice(Math.max(newest, 0)).entries()];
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
