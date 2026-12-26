'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import type { Article, ArticleTab } from '@/lib/articles';

import ArticleTabs from '@/components/ArticleTabs';

interface SectionArticlesProps {
  // Everything passed here ships to the browser, and content holds private comments.
  articles: Omit<Article, 'content' | 'related'>[];
  sectionId: string;
  showExcerpt: boolean;
  tabs: ArticleTab[];
}

interface SectionViewProps extends SectionArticlesProps {
  tagSlug?: string | null;
}

const SectionView = ({
  articles,
  sectionId,
  showExcerpt,
  tabs,
  tagSlug,
}: SectionViewProps) => {
  const section = tabs.find(({ id }) => id === sectionId);
  const currentTag = section?.tags.find(({ slug }) => slug === tagSlug);
  const shown = currentTag
    ? articles.filter(({ tags }) =>
        tags.some(({ slug }) => slug === currentTag.slug)
      )
    : articles;
  const filters = [
    { slug: undefined, name: '全部', count: articles.length },
    ...(section?.tags ?? []).map(({ slug, name }) => ({
      slug,
      name,
      count: articles.filter(({ tags }) => tags.some(tag => tag.slug === slug))
        .length,
    })),
  ];

  const path = `/articles/${sectionId}`;

  return (
    <>
      <ArticleTabs currentId={sectionId} currentTag={currentTag} tabs={tabs} />
      <div className='mt-8 flex items-baseline gap-3'>
        <h1 className='text-3xl leading-tight font-bold'>{section?.title}</h1>
        <p className='whitespace-nowrap text-muted-foreground' role='status'>
          {/* Two tags can share a count, and unchanged text is not announced. */}
          {currentTag && `${currentTag.name}，`}
          {shown.length} 篇
        </p>
      </div>
      <nav aria-label='標籤' className='mt-6'>
        <ul className='-mx-2 flex flex-wrap gap-x-0.5 gap-y-1 text-sm'>
          {filters.map(({ slug, name, count }) => (
            <li key={name}>
              <Link
                aria-current={slug === currentTag?.slug ? 'page' : undefined}
                className='flex gap-2 rounded-lg px-2 py-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground'
                href={slug ? `${path}?tag=${slug}` : path}
                scroll={false}
              >
                {name}
                <span className='tabular-nums'>{count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <ul className='mt-10 grid gap-y-10 md:grid-cols-2 md:gap-x-16 md:gap-y-12'>
        {shown.map(({ slug, title, date, description, tags }) => (
          <li key={slug}>
            <h2 className='text-lg leading-snug font-semibold text-balance'>
              <Link
                className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                href={`/articles/${slug}`}
                // Prefetching an article also downloads all its images.
                prefetch={false}
              >
                {title}
              </Link>
            </h2>
            {showExcerpt && (
              <p className='mt-1.5 line-clamp-2 leading-relaxed text-pretty text-muted-foreground'>
                {description}
              </p>
            )}
            <div className='mt-1.5 flex flex-wrap items-baseline gap-x-4 text-sm text-muted-foreground'>
              <time className='tabular-nums' dateTime={date}>
                {date}
              </time>
              <ul className='flex flex-wrap gap-x-4 [text-autospace:no-autospace]'>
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
            </div>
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
