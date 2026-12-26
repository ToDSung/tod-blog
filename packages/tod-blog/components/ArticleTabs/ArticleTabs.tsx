import Link from 'next/link';

import type { ArticleTab, ArticleTag } from '@/lib/articles';

interface ArticleTabsProps {
  tabs: ArticleTab[];
  currentId: string;
  currentTag?: ArticleTag;
}

const ArticleTabs = ({ tabs, currentId, currentTag }: ArticleTabsProps) => (
  <nav aria-label='文章分頁'>
    <ul className='flex gap-6'>
      {tabs.map(({ id, title, tags }) => (
        <li key={id}>
          <Link
            aria-current={id === currentId ? 'page' : undefined}
            className='block rounded-t-sm border-b-2 border-transparent py-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-foreground aria-[current=page]:text-foreground'
            href={
              currentTag && tags.some(({ slug }) => slug === currentTag.slug)
                ? `/articles/${id}?tag=${currentTag.slug}`
                : `/articles/${id}`
            }
          >
            {title}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
);

export default ArticleTabs;
