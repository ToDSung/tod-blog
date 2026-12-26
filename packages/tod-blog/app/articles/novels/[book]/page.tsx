import Button from '@tod-workspace/ui/components/Button';
import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import Link from 'next/link';

import type { Metadata } from 'next';

import BackLink from '@/components/BackLink';
import { getChapterPath, getChapterTitle } from '@/lib/chapters';
import { getListMetadata } from '@/lib/metadata';
import { NOVELS_SECTION, getNovel, getNovels } from '@/lib/novels';

interface NovelPageProps {
  params: Promise<{ book: string }>;
}

export const dynamicParams = false;

export const generateStaticParams = () =>
  getNovels().map(({ slug }) => ({ book: slug }));

export const generateMetadata = async ({
  params,
}: NovelPageProps): Promise<Metadata> =>
  getListMetadata(getNovel((await params).book));

const NovelPage = async ({ params }: NovelPageProps) => {
  const { path, title, intro, chapters } = getNovel((await params).book);

  return (
    <>
      <BackLink href={NOVELS_SECTION.path} title={NOVELS_SECTION.title} />
      <h1 className='mt-6 mb-8 border-b pb-6 text-3xl leading-tight font-bold'>
        {title}
      </h1>
      <MarkdownRenderer>{intro}</MarkdownRenderer>
      <div className='mt-8 flex flex-wrap gap-3'>
        <Button asChild size='lg'>
          <Link href={getChapterPath(path, 1)}>從第 1 章開始</Link>
        </Button>
        <Button asChild size='lg' variant='outline'>
          <Link href={getChapterPath(path, chapters.length)}>
            最新：第 {chapters.length} 章
          </Link>
        </Button>
      </div>
      <section aria-labelledby='chapters' className='mt-8 border-t pt-6'>
        <h2 className='text-xl font-semibold' id='chapters'>
          目錄
        </h2>
        <ol className='mt-4 space-y-3'>
          {chapters.map(chapter => (
            <li
              key={chapter.number}
              className='flex items-baseline justify-between gap-4'
            >
              <Link
                className='rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                href={getChapterPath(path, chapter.number)}
                // Scrolling a long list would download every chapter in it.
                prefetch={false}
              >
                {getChapterTitle(chapter)}
              </Link>
              <time
                className='text-sm text-muted-foreground shrink-0 tabular-nums'
                dateTime={chapter.date}
              >
                {chapter.date}
              </time>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
};

export default NovelPage;
