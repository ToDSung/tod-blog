import type { MetadataRoute } from 'next';

import { getArticleGroups } from '@/lib/articles';

const SITE_URL = 'https://tod-blog.vercel.app';

export const dynamic = 'force-static';

const sitemap = (): MetadataRoute.Sitemap => [
  { url: `${SITE_URL}/` },
  { url: `${SITE_URL}/cv` },
  { url: `${SITE_URL}/articles` },
  ...getArticleGroups()
    .flatMap(group => group.articles)
    .map(({ slug, date }) => ({
      url: `${SITE_URL}/articles/${slug}`,
      lastModified: date,
    })),
];

export default sitemap;
