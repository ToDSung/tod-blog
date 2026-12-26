import type { ArticleTag } from '@/lib/articles';

import { getArticleSections, getArticleTags } from '@/lib/articles';
import { NOVELS_SECTION } from '@/lib/novels';

export interface SectionTab {
  id: string;
  title: string;
  tags: ArticleTag[];
}

export const getSectionTabs = (): SectionTab[] => [
  ...getArticleSections().map(({ id, title, articles }) => ({
    id,
    title,
    tags: getArticleTags(articles),
  })),
  { id: NOVELS_SECTION.id, title: NOVELS_SECTION.title, tags: [] },
];
