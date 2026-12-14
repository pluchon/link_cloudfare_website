import type { APIRoute, GetStaticPaths } from 'astro';
import { CONTENT_KINDS, getPublished } from '@/lib/content';

export const getStaticPaths: GetStaticPaths = async () => {
  const paths = await Promise.all(
    CONTENT_KINDS.map(async (kind) => {
      const entries = await getPublished(kind);
      return entries.map((entry) => ({
        params: { kind, slug: entry.data.slug },
        props: { body: entry.body ?? '' },
      }));
    }),
  );
  return paths.flat();
};

export const GET: APIRoute = ({ props }) =>
  new Response((props as { body: string }).body, {
    headers: { 'content-type': 'text/markdown; charset=utf-8' },
  });
