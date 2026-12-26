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
import { NOVELS_SECTION, getNovels } from '@/lib/novels';

const TITLE = '文章清單';

export const metadata = getListMetadata({
  title: TITLE,
  description: 'Tod Sung 的個人文章',
  path: '/articles',
});

const getSectionCards = () => {
  const novels = getNovels();

  return [
    ...getArticleSections().map(({ id, title, articles }) => ({
      id,
      title,
      count: `${articles.length} 篇`,
      links: getArticleTags(articles).map(({ slug, name }) => ({
        href: `/articles/${id}?tag=${slug}`,
        name,
      })),
    })),
    {
      id: NOVELS_SECTION.id,
      title: NOVELS_SECTION.title,
      count: `${novels.length} 本`,
      links: novels.map(({ path, title }) => ({ href: path, name: title })),
    },
  ];
};

const ArticlesPage = () => (
  <>
    <h1 className='text-4xl font-bold'>{TITLE}</h1>
    <div className='mt-6 flex flex-col md:mt-4'>
      <MarkdownRenderer className='order-last mt-12 border-t pt-10 md:order-none md:mt-0 md:border-t-0 md:pt-0 md:[--typeset-flow:1em]'>
        {getArticlesIntro()}
      </MarkdownRenderer>
      <div className='grid gap-6 md:mt-6 md:grid-cols-2'>
        {getSectionCards().map(({ id, title, count, links }) => (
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
              <span className='text-base text-muted-foreground'>{count}</span>
            </CardHeader>
            <CardContent className='px-6'>
              <ul className='flex flex-wrap gap-2'>
                {links.map(({ href, name }) => (
                  <li key={href} className='relative'>
                    <TagLink href={href}>{name}</TagLink>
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
