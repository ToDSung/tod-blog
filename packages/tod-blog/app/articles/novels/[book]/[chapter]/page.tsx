import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';
import { notFound } from 'next/navigation';

import type { Metadata } from 'next';

import ArticleGrid from '@/app/articles/components/ArticleGrid';
import BackLink from '@/components/BackLink';
import ChapterKeys from '@/components/ChapterKeys';
import ChapterNav from '@/components/ChapterNav';
import { getChapterPath, getChapterTitle } from '@/lib/chapters';
import { getNovel, getNovels } from '@/lib/novels';

interface ChapterPageProps {
  params: Promise<{ book: string; chapter: string }>;
}

export const dynamicParams = false;

export const generateStaticParams = () =>
  getNovels().flatMap(({ slug, chapters }) =>
    chapters.map(({ number }) => ({ book: slug, chapter: String(number) }))
  );

const getPageData = async (params: ChapterPageProps['params']) => {
  const { book, chapter: number } = await params;
  const novel = getNovel(book);
  const chapter = novel.chapters.find(entry => String(entry.number) === number);
  if (!chapter) notFound();
  return { novel, chapter };
};

export const generateMetadata = async ({
  params,
}: ChapterPageProps): Promise<Metadata> => {
  const { novel, chapter } = await getPageData(params);
  const title = `${getChapterTitle(chapter)}｜${novel.title}`;
  const description = `《${novel.title}》${getChapterTitle(chapter)}`;
  const url = getChapterPath(novel.path, chapter.number);

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: 'article',
      publishedTime: chapter.date,
    },
  };
};

const ChapterPage = async ({ params }: ChapterPageProps) => {
  const { novel, chapter } = await getPageData(params);
  const chapters = novel.chapters.map(({ number, title }) => ({
    number,
    title,
  }));
  const index = novel.chapters.indexOf(chapter);
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const navProps = {
    bookPath: novel.path,
    chapters,
    current: { number: chapter.number, title: chapter.title },
    previous,
    next,
  };

  return (
    <ArticleGrid
      backLink={<BackLink href={novel.path} title={novel.title} />}
      info={
        <>
          <time className='tabular-nums' dateTime={chapter.date}>
            {chapter.date}
          </time>
          {(previous || next) && (
            <p className='mt-1 hidden lg:block'>
              按 {previous && '← '}
              {next && '→ '}換章
            </p>
          )}
        </>
      }
      title={getChapterTitle(chapter)}
    >
      <ChapterKeys
        nextPath={next && getChapterPath(novel.path, next.number)}
        previousPath={previous && getChapterPath(novel.path, previous.number)}
      />
      <div className='max-w-[40ic]'>
        <ChapterNav {...navProps} label='上方章節導覽' />
        <MarkdownRenderer className='mt-8 mb-12 text-pretty'>
          {chapter.content}
        </MarkdownRenderer>
        <ChapterNav {...navProps} label='下方章節導覽' />
      </div>
    </ArticleGrid>
  );
};

export default ChapterPage;
