import type { MetadataRoute } from 'next';

import { getArticleTabs, getArticles } from '@/lib/articles';
import { getChapterPath } from '@/lib/chapters';
import { getNovels } from '@/lib/novels';

const SITE_URL = 'https://tod-blog.vercel.app';

export const dynamic = 'force-static';

const sitemap = (): MetadataRoute.Sitemap => [
  { url: `${SITE_URL}/` },
  { url: `${SITE_URL}/cv` },
  ...getArticleTabs().map(({ id }) => ({
    url: `${SITE_URL}/articles/${id}`,
  })),
  ...getArticles().map(({ slug, date }) => ({
    url: `${SITE_URL}/articles/${slug}`,
    lastModified: date,
  })),
  ...getNovels().flatMap(({ path, chapters }) => [
    { url: `${SITE_URL}${path}` },
    ...chapters.map(({ number, date }) => ({
      url: `${SITE_URL}${getChapterPath(path, number)}`,
      lastModified: date,
    })),
  ]),
];

export default sitemap;
