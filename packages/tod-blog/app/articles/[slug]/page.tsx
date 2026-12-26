import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { Metadata } from 'next';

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

  const backLink = (
    <Link
      className='rounded-sm text-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring'
      href={sectionPath}
    >
      ← 回{section.title}
    </Link>
  );
  const info = (
    <div className='text-sm text-muted-foreground'>
      <time className='tabular-nums' dateTime={date}>
        {date}
      </time>
      <ul className='mt-1 flex flex-wrap gap-x-4 gap-y-1'>
        {tags.map(tag => (
          <li key={tag.slug}>
            <Link
              className='inline-block rounded-sm py-0.5 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring'
              href={`${sectionPath}?tag=${tag.slug}`}
            >
              {tag.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className='lg:grid lg:grid-cols-[minmax(0,40ic)_minmax(13rem,1fr)] lg:gap-x-16'>
      <article>
        <header>
          <div className='mb-6 lg:hidden'>{backLink}</div>
          <h1 className='text-3xl leading-tight font-bold text-balance'>
            {title}
          </h1>
          <div className='mt-4 lg:hidden'>{info}</div>
        </header>
        <MarkdownRenderer className='mt-10 max-w-[40ic] text-pretty lg:mt-8'>
          {content}
        </MarkdownRenderer>
      </article>
      {/* The negative margin and padding keep overflow from cutting off focus rings. */}
      <aside className='lg:sticky lg:top-[6.2rem] lg:-mx-1 lg:max-h-[calc(100dvh-6.2rem)] lg:self-start lg:overflow-y-auto lg:px-1 lg:pt-2 lg:pb-6'>
        <div className='hidden lg:block'>
          {backLink}
          <div className='mt-10.5'>{info}</div>
        </div>
        {related.length > 0 && (
          <nav aria-labelledby='related-articles' className='mt-16 lg:mt-8'>
            <h2 className='font-semibold' id='related-articles'>
              相關文章
            </h2>
            <ul className='mt-4 space-y-4'>
              {related.map(article => (
                <li key={article.slug}>
                  <Link
                    className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                    href={`/articles/${article.slug}`}
                    // Prefetching an article also downloads all its images.
                    prefetch={false}
                  >
                    {article.title}
                  </Link>
                  <time
                    className='mt-0.5 block text-sm text-muted-foreground tabular-nums'
                    dateTime={article.date}
                  >
                    {article.date}
                  </time>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>
    </div>
  );
};

export default ArticlePage;
