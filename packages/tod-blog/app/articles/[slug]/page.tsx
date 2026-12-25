import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { Metadata } from 'next';

import TagLink from '@/components/TagLink';
import {
  getArticle,
  getArticleSections,
  getArticles,
  getRelatedArticles,
} from '@/lib/articles';

interface ArticlePageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export const generateStaticParams = () =>
  getArticles().map(({ slug }) => ({ slug }));

export const generateMetadata = async ({
  params,
}: ArticlePageProps): Promise<Metadata> => {
  const { slug } = await params;
  const { title, description, date } = getArticle(slug);
  const url = `/articles/${slug}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: 'article',
      publishedTime: date,
    },
  };
};

const ArticlePage = async ({ params }: ArticlePageProps) => {
  const { slug } = await params;
  const { title, date, tags, content } = getArticle(slug);
  const section = getArticleSections().find(({ articles }) =>
    articles.some(article => article.slug === slug)
  );
  if (!section) notFound();
  const sectionPath = `/articles/${section.id}`;
  const related = getRelatedArticles(slug);

  return (
    <>
      <Link
        className='inline-block rounded-sm py-0.5 text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
        href={sectionPath}
      >
        ← 回{section.title}
      </Link>
      <article className='mt-6'>
        <header className='mb-8 border-b pb-6'>
          <h1 className='text-3xl leading-tight font-bold'>{title}</h1>
          <div className='mt-4 flex flex-wrap items-center gap-x-4 gap-y-3'>
            <time className='text-sm text-muted-foreground' dateTime={date}>
              {date}
            </time>
            <ul className='flex flex-wrap gap-2'>
              {tags.map(tag => (
                <li key={tag.slug}>
                  <TagLink href={`${sectionPath}?tag=${tag.slug}`}>
                    {tag.name}
                  </TagLink>
                </li>
              ))}
            </ul>
          </div>
        </header>
        <MarkdownRenderer>{content}</MarkdownRenderer>
      </article>
      {related.length > 0 && (
        <nav aria-labelledby='related-articles' className='mt-8 border-t pt-6'>
          <h2 className='text-xl font-semibold' id='related-articles'>
            相關文章
          </h2>
          <ul className='mt-4 space-y-3'>
            {related.map(article => (
              <li
                key={article.slug}
                className='flex items-baseline justify-between gap-4'
              >
                <Link
                  className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                  href={`/articles/${article.slug}`}
                  // Prefetching an article also downloads all its images.
                  prefetch={false}
                >
                  {article.title}
                </Link>
                <time
                  className='text-sm text-muted-foreground tabular-nums'
                  dateTime={article.date}
                >
                  {article.date.slice(0, 4)}
                </time>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
};

export default ArticlePage;
