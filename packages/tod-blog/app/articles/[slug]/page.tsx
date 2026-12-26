import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { Metadata } from 'next';

import ArticleGrid from '@/app/articles/components/ArticleGrid';
import BackLink from '@/components/BackLink';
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

  const info = (
    <>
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
    </>
  );

  return (
    <ArticleGrid
      backLink={<BackLink href={sectionPath} title={section.title} />}
      info={info}
      related={
        related.length > 0 && (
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
        )
      }
      title={title}
    >
      <MarkdownRenderer className='max-w-[40ic] text-pretty'>
        {content}
      </MarkdownRenderer>
    </ArticleGrid>
  );
};

export default ArticlePage;
