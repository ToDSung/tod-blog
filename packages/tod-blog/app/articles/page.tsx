import Badge from '@tod-workspace/ui/components/Badge';
import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';

import type { Metadata } from 'next';

import { getArticleGroups, getArticlesIntro } from '@/lib/articles';

const TITLE = '文章清單';
const DESCRIPTION = 'Tod Sung 的個人筆記';
const URL_PATH = '/articles';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL_PATH },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: URL_PATH,
    type: 'website',
  },
};

const ArticlesPage = () => {
  return (
    <>
      <h1 className='mb-6 text-3xl font-bold'>{TITLE}</h1>
      <MarkdownRenderer>{getArticlesIntro()}</MarkdownRenderer>
      {getArticleGroups().map(({ category, articles }) => (
        <section key={category} className='mt-12'>
          <h2 className='border-b pb-2 text-2xl font-semibold'>{category}</h2>
          <ul className='divide-y'>
            {articles.map(({ slug, title, date, description, tags }) => (
              <li key={slug} className='flex flex-col gap-2 py-5'>
                <h3 className='text-lg font-medium'>
                  <Link href={`/articles/${slug}`} className='hover:underline'>
                    {title}
                  </Link>
                </h3>
                <p className='leading-relaxed text-muted-foreground'>
                  {description}
                </p>
                <div className='flex flex-wrap items-center gap-2 text-sm text-muted-foreground'>
                  <time dateTime={date}>{date}</time>
                  {tags.map(tag => (
                    <Badge key={tag} variant='secondary'>
                      {tag}
                    </Badge>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
};

export default ArticlesPage;
