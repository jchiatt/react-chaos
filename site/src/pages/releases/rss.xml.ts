import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getCollection } from 'astro:content';
import { announced } from '../../data/releases';

export async function GET(context: APIContext) {
  const releases = await getCollection('releases');
  return rss({
    title: 'React Chaos releases',
    description: 'What changed in each release of React Chaos.',
    site: context.site!,
    trailingSlash: false,
    items: releases
      .sort((a, b) => a.data.order - b.data.order)
      .map(({ data: { version }, body = '', rendered }) => ({
        title: `React Chaos ${version}`,
        link: announced[version] ?? `/releases#v${version}`,
        // Its first paragraph, as plain words.
        description: body
          .split(/\n\s*\n/)[0]!
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replaceAll('`', ''),
        // The highlighter brings its own style and script, which no feed takes.
        content: (rendered?.html ?? '').replace(
          /<link rel="stylesheet"[^>]*>|<script\b[^>]*><\/script>/g,
          '',
        ),
      })),
  });
}
