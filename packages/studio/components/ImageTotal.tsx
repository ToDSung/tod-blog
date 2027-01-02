'use client';

import { batchAhead } from '@/lib/batch';
import { useSnapshot } from '@/state/StudioProvider';

export interface ImageTotalProps {
  batchId: string;
  /** Null when the prompts draw different numbers of images. */
  imagesPerPrompt: number | null;
  prompts: number;
  total: number;
}

const ImageTotal = ({
  batchId,
  imagesPerPrompt,
  prompts,
  total,
}: ImageTotalProps) => {
  const snapshot = useSnapshot();
  const ahead = batchAhead(snapshot, batchId);

  return (
    <p className='min-w-0 flex-1 text-[0.8rem] text-pretty text-muted-foreground tabular-nums'>
      {prompts} 則{imagesPerPrompt !== null && ` × 每則 ${imagesPerPrompt} 張`}
      ，共 {total} 張{ahead && `，會排在「${ahead.name}」後面`}
    </p>
  );
};

export default ImageTotal;
