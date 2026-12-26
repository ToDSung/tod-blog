import Button from '@tod-workspace/ui/components/Button';
import Link from 'next/link';

import type { ChapterLabel } from '@/lib/chapters';

import ChapterFinder from '@/components/ChapterFinder';
import { getChapterPath } from '@/lib/chapters';

interface ChapterNavProps {
  bookPath: string;
  // Everything passed here ships to the browser, so leave the prose out.
  chapters: ChapterLabel[];
  current: ChapterLabel;
  label: string;
}

const ChapterNav = ({
  bookPath,
  chapters,
  current,
  label,
}: ChapterNavProps) => {
  const index = chapters.findIndex(({ number }) => number === current.number);
  const previous = chapters[index - 1];
  const next = chapters[index + 1];

  return (
    <nav
      aria-label={label}
      className='grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2'
    >
      {previous ? (
        <Button
          asChild
          className='max-w-full shrink justify-self-start'
          variant='outline'
        >
          <Link href={getChapterPath(bookPath, previous.number)} rel='prev'>
            <span aria-hidden>←</span>
            <span className='sr-only'>上一章，</span>
            <span className='truncate'>
              第 {previous.number} 章
              <span className='hidden sm:inline'>：{previous.title}</span>
            </span>
          </Link>
        </Button>
      ) : (
        <span />
      )}
      <ChapterFinder
        bookPath={bookPath}
        chapters={chapters}
        current={current}
      />
      {next ? (
        <Button
          asChild
          className='max-w-full shrink justify-self-end'
          variant='outline'
        >
          <Link href={getChapterPath(bookPath, next.number)} rel='next'>
            <span className='sr-only'>下一章，</span>
            <span className='truncate'>
              第 {next.number} 章
              <span className='hidden sm:inline'>：{next.title}</span>
            </span>
            <span aria-hidden>→</span>
          </Link>
        </Button>
      ) : (
        <span className='justify-self-end text-sm text-muted-foreground'>
          已是最新章
        </span>
      )}
    </nav>
  );
};

export default ChapterNav;
