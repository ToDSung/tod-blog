import Link from 'next/link';

import type { ArticleTag } from '@/lib/articles';
import type { SectionTab } from '@/lib/sections';

interface SectionTabsProps {
  currentId: string;
  currentTag?: ArticleTag;
  sections: SectionTab[];
}

const SectionTabs = ({ currentId, currentTag, sections }: SectionTabsProps) => (
  <nav aria-label='類別'>
    <ul className='flex gap-6 border-b'>
      {sections.map(({ id, title, tags }) => (
        <li key={id}>
          <Link
            aria-current={id === currentId ? 'page' : undefined}
            className='-mb-px block rounded-t-sm border-b-2 border-transparent py-2 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-foreground aria-[current=page]:text-foreground'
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

export default SectionTabs;
