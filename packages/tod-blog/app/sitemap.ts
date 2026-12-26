import type { MetadataRoute } from 'next';

import { getArticleSections, getArticles } from '@/lib/articles';
import { getChapterPath } from '@/lib/chapters';
import { NOVELS_SECTION, getNovels } from '@/lib/novels';

const SITE_URL = 'https://tod-blog.vercel.app';

export const dynamic = 'force-static';

const sitemap = (): MetadataRoute.Sitemap => [
  { url: `${SITE_URL}/` },
  { url: `${SITE_URL}/cv` },
  { url: `${SITE_URL}/articles` },
  ...getArticleSections().map(({ id }) => ({
    url: `${SITE_URL}/articles/${id}`,
  })),
  ...getArticles().map(({ slug, date }) => ({
    url: `${SITE_URL}/articles/${slug}`,
    lastModified: date,
  })),
  { url: `${SITE_URL}${NOVELS_SECTION.path}` },
  ...getNovels().flatMap(({ path, chapters }) => [
    { url: `${SITE_URL}${path}` },
    ...chapters.map(({ number, date }) => ({
      url: `${SITE_URL}${getChapterPath(path, number)}`,
      lastModified: date,
    })),
  ]),
];

export default sitemap;
