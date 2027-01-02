'use client';

import Button from '@tod-workspace/ui/components/Button';
import Sheet, {
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@tod-workspace/ui/components/Sheet';
import { useState } from 'react';

import { reportFailure } from '@/lib/feedback';
import { useStudio } from '@/state/StudioProvider';

const scrollToEnd = (element: HTMLPreElement | null) => {
  if (element) element.scrollTop = element.scrollHeight;
};

const OutputSheet = () => {
  const { client } = useStudio();
  const [lines, setLines] = useState<string[] | null>(null);

  const handleOpenChange = (open: boolean) => {
    if (!open) return;
    setLines(null);
    reportFailure(client.readEngineOutput().then(setLines));
  };

  return (
    <Sheet onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button size='sm' variant='ghost'>
          引擎輸出
        </Button>
      </SheetTrigger>
      <SheetContent
        className='gap-0 data-[side=right]:sm:max-w-2xl'
        showCloseButton={false}
      >
        <div className='flex items-start justify-between gap-4 pr-4'>
          <SheetHeader>
            <SheetTitle>引擎輸出</SheetTitle>
            <SheetDescription>最後 200 行，最新的在最下面。</SheetDescription>
          </SheetHeader>
          <SheetClose asChild>
            <Button className='mt-4' size='sm' variant='outline'>
              關閉
            </Button>
          </SheetClose>
        </div>
        {lines && (
          <pre
            ref={scrollToEnd}
            aria-label='最後 200 行輸出'
            className='min-h-0 flex-1 overflow-auto px-4 pb-4 font-mono text-xs leading-relaxed'
            role='log'
            tabIndex={0}
          >
            {lines.join('\n')}
          </pre>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default OutputSheet;
