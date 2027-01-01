'use client';

import Button from '@tod-workspace/ui/components/Button';
import { toast } from '@tod-workspace/ui/components/Toaster';
import Link from 'next/link';
import { useId, useState } from 'react';

import type { MouseEvent } from 'react';

import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { batchHref } from '@/state/useSelectedBatch';
import { useTask } from '@/state/useTask';

const DOUBLE_CLICK_MS = 500;

const reportLeaving = () => {
  toast.info('離開結果時還沒處理完。成功的話，新批次會出現在批次清單。');
};

const reportDeletedMenus = (batchName: string, menuNames: string[]) => {
  if (menuNames.length === 0) return;
  const names = menuNames.map(name => `「${name}」`).join('');
  toast.warning(`從「${batchName}」載回的設定少了已刪除的選單：${names}`, {
    action: { label: '知道了', onClick: () => {} },
    description: '生圖時不會套用這些選單的 LoRA。',
    duration: Infinity,
  });
};

export interface RecordActionsProps {
  batchName: string;
  imageId: string;
  /** Counts from 1, as the label of the thumbnail does. */
  place: number;
}

const RecordActions = ({ batchName, imageId, place }: RecordActionsProps) => {
  const { client } = useStudio();
  const { batches } = useSnapshot();
  const { error, run, running } = useTask(reportLeaving);
  const [attempt, setAttempt] = useState('');
  const [redrawn, setRedrawn] = useState<{
    batchId: string;
    place: number;
  } | null>(null);
  const noteId = useId();
  const redrawnBatch = batches.find(({ id }) => id === redrawn?.batchId);

  const start = (event: MouseEvent, label: string, task: () => void) => {
    // The first click of a double click may already have finished its work.
    if (running || event.detail > 1) return;
    setAttempt(label);
    setRedrawn(null);
    task();
  };

  const redraw = () =>
    void run(
      () => client.redrawImage(imageId),
      batchId => setRedrawn({ batchId, place })
    );

  const restore = () =>
    void run(
      async () => {
        // Otherwise the second click of a double click hits a control of the settings.
        const doubleClickOver = new Promise(resolve => {
          setTimeout(resolve, DOUBLE_CLICK_MS);
        });
        const restored = await client.restoreSettings(imageId);
        reportDeletedMenus(batchName, restored.deletedMenuNames);
        await doubleClickOver;
        return restored.batchId;
      },
      batchId =>
        window.history.pushState(null, '', batchHref(batchId, 'settings'))
    );

  return (
    <>
      {/* Above the buttons, which stay under the pointer when it grows. */}
      <div
        className={
          error || redrawnBatch
            ? 'flex basis-full flex-wrap items-center gap-2.5 text-[0.8rem] leading-relaxed'
            : 'sr-only'
        }
        role='status'
      >
        {error && (
          <p className='min-w-0 wrap-anywhere text-destructive'>
            {attempt}：{error}
          </p>
        )}
        {redrawn && redrawnBatch && (
          <>
            <p className='min-w-0 wrap-anywhere'>
              第 {redrawn.place} 張已送出重畫，新批次是「{redrawnBatch.name}」。
            </p>
            <Button asChild size='sm' variant='outline'>
              <Link href={batchHref(redrawnBatch.id)}>查看新批次</Link>
            </Button>
          </>
        )}
      </div>
      <Button
        aria-describedby={noteId}
        aria-disabled={running}
        className='aria-disabled:opacity-50'
        size='lg'
        onClick={event => start(event, `沒有重畫第 ${place} 張`, redraw)}
      >
        重畫
      </Button>
      <Button
        aria-disabled={running}
        className='aria-disabled:opacity-50'
        size='lg'
        variant='outline'
        onClick={event => start(event, `沒有載回第 ${place} 張的設定`, restore)}
      >
        載回設定
      </Button>
      <p
        className='basis-full text-[0.8rem] text-pretty text-muted-foreground'
        id={noteId}
      >
        重畫使用這份紀錄的提示詞與 LoRA，不重新抽選。
      </p>
    </>
  );
};

export default RecordActions;
