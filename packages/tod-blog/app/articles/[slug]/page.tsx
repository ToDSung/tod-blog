import Badge from '@tod-workspace/ui/components/Badge';
import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';

import type { Metadata } from 'next';

import { getArticle, getArticleGroups } from '@/lib/articles';

interface ArticlePageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export const generateStaticParams = () =>
  getArticleGroups()
    .flatMap(group => group.articles)
    .map(({ slug }) => ({ slug }));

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
  const { title, date, category, tags, content } = getArticle(slug);

  return (
    <>
      <Link
        href='/articles'
        className='text-sm text-muted-foreground hover:underline'
      >
        ← 回文章清單
      </Link>
      <article className='mt-6'>
        <header className='mb-8 border-b pb-6'>
          <h1 className='text-3xl leading-tight font-bold'>{title}</h1>
          <div className='mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground'>
            <time dateTime={date}>{date}</time>
            <Badge variant='outline'>{category}</Badge>
            {tags.map(tag => (
              <Badge key={tag} variant='secondary'>
                {tag}
              </Badge>
            ))}
          </div>
        </header>
        <MarkdownRenderer>{content}</MarkdownRenderer>
      </article>
    </>
  );
};

export default ArticlePage;
