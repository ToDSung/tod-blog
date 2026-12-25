import Card, {
  CardContent,
  CardHeader,
} from '@tod-workspace/ui/components/Card';
import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';

import TagLink from '@/components/TagLink';
import {
  getArticleSections,
  getArticleTags,
  getArticlesIntro,
} from '@/lib/articles';
import { getListMetadata } from '@/lib/metadata';

const TITLE = '文章清單';

export const metadata = getListMetadata({
  title: TITLE,
  description: 'Tod Sung 的個人筆記',
  path: '/articles',
});

const ArticlesPage = () => (
  <>
    <h1 className='text-4xl font-bold'>{TITLE}</h1>
    <div className='mt-6 flex flex-col md:mt-4'>
      <MarkdownRenderer className='order-last mt-12 border-t pt-10 md:order-none md:mt-0 md:border-t-0 md:pt-0 md:[--typeset-flow:1em]'>
        {getArticlesIntro()}
      </MarkdownRenderer>
      <div className='grid gap-6 md:mt-6 md:grid-cols-2'>
        {getArticleSections().map(({ id, title, articles }) => (
          <Card key={id} className='relative gap-5 py-6'>
            <CardHeader className='grid-cols-[1fr_auto] items-baseline px-6'>
              <h2 className='text-2xl font-bold'>
                <Link
                  className='rounded-sm underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                  href={`/articles/${id}`}
                >
                  {title}
                </Link>
              </h2>
              <span className='text-base text-muted-foreground'>
                {articles.length} 篇
              </span>
            </CardHeader>
            <CardContent className='px-6'>
              <ul className='flex flex-wrap gap-2'>
                {getArticleTags(articles).map(({ slug, name }) => (
                  <li key={slug} className='relative'>
                    <TagLink href={`/articles/${id}?tag=${slug}`}>
                      {name}
                    </TagLink>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  </>
);

export default ArticlesPage;
