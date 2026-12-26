'use client';

import Button from '@tod-workspace/ui/components/Button';
import Command, {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@tod-workspace/ui/components/Command';
import Dialog, {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import type { ChapterLabel } from '@/lib/chapters';

import { getChapterPath, getChapterTitle } from '@/lib/chapters';

interface ChapterFinderProps {
  bookPath: string;
  chapters: ChapterLabel[];
  current: ChapterLabel;
}

interface ChapterSearchProps extends Omit<ChapterFinderProps, 'bookPath'> {
  onSelect: (number: number) => void;
}

const EMPTY_MESSAGE = '找不到章節';

// NFKC turns the full-width digits of a Chinese input method into ASCII.
const normalize = (text: string) =>
  text.normalize('NFKC').replace(/\s/g, '').toLowerCase();

const findChapters = (chapters: ChapterLabel[], search: string) => {
  const query = normalize(search);
  const typed = Number(/^第?(\d+)章?$/.exec(query)?.[1]);
  const exact = chapters.filter(({ number }) => number === typed);
  const partial = chapters.filter(
    chapter =>
      chapter.number !== typed &&
      normalize(getChapterTitle(chapter)).includes(query)
  );
  return [...exact, ...partial];
};

const ChapterSearch = ({ chapters, current, onSelect }: ChapterSearchProps) => {
  const [search, setSearch] = useState<string>();
  const [highlighted, setHighlighted] = useState(getChapterTitle(current));
  const listRef = useRef<HTMLDivElement>(null);
  const results = findChapters(chapters, search ?? '');

  // Undefined means nothing was typed yet, so the list stays at the current chapter.
  useEffect(() => {
    if (search !== undefined) listRef.current?.scrollTo({ top: 0 });
  }, [search]);

  const handleSearch = (text: string) => {
    setSearch(text);
    // Left to itself, the list scrolls back to the row highlighted before.
    const [best] = findChapters(chapters, text);
    setHighlighted(best ? getChapterTitle(best) : '');
  };

  return (
    // The built-in filter is fuzzy and keeps its order after the input is cleared.
    <Command
      label='搜尋章節'
      shouldFilter={false}
      value={highlighted}
      onValueChange={setHighlighted}
    >
      <CommandInput
        placeholder='輸入章號或章名'
        value={search ?? ''}
        onValueChange={handleSearch}
      />
      {/* A live region is announced only if it exists before its text changes. */}
      <p className='sr-only' role='status'>
        {results.length === 0 && EMPTY_MESSAGE}
      </p>
      <CommandList ref={listRef} label='章節'>
        <CommandEmpty aria-hidden>{EMPTY_MESSAGE}</CommandEmpty>
        <CommandGroup>
          {results.map(chapter => (
            <CommandItem
              key={chapter.number}
              aria-current={
                chapter.number === current.number ? 'page' : undefined
              }
              className='py-2 aria-[current=page]:font-semibold'
              value={getChapterTitle(chapter)}
              onSelect={() => onSelect(chapter.number)}
            >
              {getChapterTitle(chapter)}
              {chapter.number === current.number && (
                <span className='ml-auto shrink-0 text-xs font-normal text-muted-foreground'>
                  目前章節
                </span>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
};

const ChapterFinder = ({ bookPath, chapters, current }: ChapterFinderProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const router = useRouter();

  const goToChapter = (number: number) => {
    setIsOpen(false);
    router.push(getChapterPath(bookPath, number));
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button className='tabular-nums' variant='outline'>
          目錄 {current.number}/{chapters.length}
        </Button>
      </DialogTrigger>
      <DialogContent
        className='top-16 translate-y-0 overflow-hidden p-0 font-sans sm:top-1/4'
        showCloseButton={false}
      >
        <DialogHeader className='sr-only'>
          <DialogTitle>目錄</DialogTitle>
          <DialogDescription>輸入章號或章名，選一章前往。</DialogDescription>
        </DialogHeader>
        <ChapterSearch
          chapters={chapters}
          current={current}
          onSelect={goToChapter}
        />
      </DialogContent>
    </Dialog>
  );
};

export default ChapterFinder;
