import rss from '@astrojs/rss';
import { site } from '@config/site';
import type { APIRoute } from 'astro';
import { entryHref, getAllPublished } from '@/lib/content';

export const GET: APIRoute = async (context) => {
  const items = (await getAllPublished()).slice(0, 30);

  return rss({
    title: site.name,
    description: site.description,
    site: context.site ?? site.url,
    customData: `<language>${site.lang}</language>`,
    items: items.map(({ kind, entry }) => ({
      title: entry.data.title,
      link: entryHref(kind, entry.data.slug),
      description: entry.data.summary,
      pubDate: entry.data.publishedAt,
      categories: entry.data.tags,
    })),
  });
};
