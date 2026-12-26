import Link from 'next/link';

import ArticleTabs from '@/components/ArticleTabs';
import { getArticleTabs } from '@/lib/articles';
import { getChapterPath } from '@/lib/chapters';
import { getListMetadata } from '@/lib/metadata';
import { NOVELS_SECTION, getNovels } from '@/lib/novels';

export const generateMetadata = () =>
  getListMetadata({
    title: NOVELS_SECTION.title,
    description: `AI 撰寫的小說，共 ${getNovels().length} 本`,
    path: NOVELS_SECTION.path,
  });

const NovelsPage = () => {
  const novels = getNovels();

  return (
    <>
      <ArticleTabs currentId={NOVELS_SECTION.id} tabs={getArticleTabs()} />
      <div className='mt-8 flex items-baseline gap-3'>
        <h1 className='text-3xl leading-tight font-bold'>
          {NOVELS_SECTION.title}
        </h1>
        <p className='whitespace-nowrap text-muted-foreground'>
          {novels.length} 本
        </p>
      </div>
      <ul className='mt-10 grid gap-y-10 md:grid-cols-2 md:gap-x-16 md:gap-y-12'>
        {novels.map(({ slug, path, title, description, chapters }) => (
          <li key={slug}>
            <h2 className='text-lg leading-snug font-semibold text-balance'>
              <Link
                className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                href={path}
              >
                {title}
              </Link>
            </h2>
            <p className='mt-1.5 leading-relaxed text-pretty text-muted-foreground'>
              {description}
            </p>
            <div className='mt-1.5 flex flex-wrap items-baseline gap-x-4 text-sm text-muted-foreground'>
              <p>連載中，{chapters.length} 章</p>
              <Link
                className='inline-block rounded-sm py-0.5 underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring'
                href={getChapterPath(path, 1)}
              >
                從第 1 章開始
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
};

export default NovelsPage;
