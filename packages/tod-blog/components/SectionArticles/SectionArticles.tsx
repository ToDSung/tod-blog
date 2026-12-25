'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import type { Article, ArticleSection, ArticleTag } from '@/lib/articles';

import TagLink from '@/components/TagLink';

interface SectionArticlesProps {
  // Everything passed here ships to the browser, and content holds private comments.
  articles: Omit<Article, 'content' | 'related'>[];
  sectionId: string;
  sections: (Pick<ArticleSection, 'id' | 'title'> & { tags: ArticleTag[] })[];
  showExcerpt: boolean;
}

interface SectionViewProps extends SectionArticlesProps {
  tagSlug?: string | null;
}

const SectionView = ({
  articles,
  sectionId,
  sections,
  showExcerpt,
  tagSlug,
}: SectionViewProps) => {
  const section = sections.find(({ id }) => id === sectionId);
  const currentTag = section?.tags.find(({ slug }) => slug === tagSlug);
  const shown = currentTag
    ? articles.filter(({ tags }) =>
        tags.some(({ slug }) => slug === currentTag.slug)
      )
    : articles;

  const path = `/articles/${sectionId}`;

  return (
    <>
      <nav aria-label='類別'>
        <ul className='flex gap-6 border-b'>
          {sections.map(({ id, title, tags }) => (
            <li key={id}>
              <Link
                aria-current={id === sectionId ? 'page' : undefined}
                className='-mb-px block rounded-t-sm border-b-2 border-transparent py-2 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-foreground aria-[current=page]:text-foreground'
                href={
                  currentTag &&
                  tags.some(({ slug }) => slug === currentTag.slug)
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
      <div className='mt-10 flex items-baseline gap-4'>
        <h1 className='text-4xl font-bold'>{section?.title}</h1>
        <p className='text-muted-foreground' role='status'>
          {/* Two tags can share a count, and unchanged text is not announced. */}
          {currentTag && `${currentTag.name}，`}
          {shown.length} 篇
        </p>
      </div>
      <nav aria-label='標籤' className='mt-6'>
        <ul className='flex flex-wrap gap-2'>
          <li>
            <TagLink href={path} isCurrent={!currentTag} scroll={false}>
              全部
            </TagLink>
          </li>
          {section?.tags.map(({ slug, name }) => (
            <li key={slug}>
              <TagLink
                href={`${path}?tag=${slug}`}
                isCurrent={slug === currentTag?.slug}
                scroll={false}
              >
                {name}
              </TagLink>
            </li>
          ))}
        </ul>
      </nav>
      <ul className='mt-4 divide-y'>
        {shown.map(({ slug, title, date, description, tags }) => (
          <li key={slug} className='py-5'>
            <div className='flex items-baseline justify-between gap-4'>
              <h2 className='text-lg font-semibold'>
                <Link
                  className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                  href={`/articles/${slug}`}
                  // Prefetching an article also downloads all its images.
                  prefetch={false}
                >
                  {title}
                </Link>
              </h2>
              <time
                className='text-sm text-muted-foreground tabular-nums'
                dateTime={date}
              >
                {date.slice(0, 4)}
              </time>
            </div>
            {showExcerpt && (
              <p className='mt-1 line-clamp-2 leading-relaxed text-muted-foreground'>
                {description}
              </p>
            )}
            <ul className='mt-1.5 flex flex-wrap gap-x-4 text-sm text-muted-foreground'>
              {tags.map(tag => (
                <li key={tag.slug}>
                  <Link
                    className='inline-block rounded-sm py-0.5 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                    href={`${path}?tag=${tag.slug}`}
                  >
                    #{tag.name}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
};

const FilteredSectionView = (props: SectionArticlesProps) => (
  <SectionView {...props} tagSlug={useSearchParams().get('tag')} />
);

const SectionArticles = (props: SectionArticlesProps) => (
  <Suspense fallback={<SectionView {...props} />}>
    <FilteredSectionView {...props} />
  </Suspense>
);

export default SectionArticles;
