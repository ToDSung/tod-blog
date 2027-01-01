'use client';

import type { Batch } from '@/api/types';

import { batchAhead, plannedImages, plannedPrompts } from '@/lib/batch';
import { useSnapshot } from '@/state/StudioProvider';

export interface ImageTotalProps {
  /** With the prompts and settings on screen, which may be newer than the saved ones. */
  batch: Batch;
}

const ImageTotal = ({ batch }: ImageTotalProps) => {
  const snapshot = useSnapshot();
  const ahead = batchAhead(snapshot, batch.id);

  return (
    <p className='min-w-0 flex-1 text-[0.8rem] text-pretty text-muted-foreground tabular-nums'>
      {plannedPrompts(batch)} 則 × 每則 {batch.settings.imagesPerPrompt} 張，共{' '}
      {plannedImages(batch)} 張{ahead && `，會排在「${ahead.name}」後面`}
    </p>
  );
};

export default ImageTotal;
