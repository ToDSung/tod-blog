'use client';

import Button from '@tod-workspace/ui/components/Button';
import { toast } from '@tod-workspace/ui/components/Toaster';
import Link from 'next/link';
import { useId, useState } from 'react';

import type { MouseEvent } from 'react';

import ConfirmDialog from '@/components/ConfirmDialog';
import { reportDeletedMenus } from '@/lib/feedback';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';
import { batchHref } from '@/state/useSelectedBatch';
import { useTask } from '@/state/useTask';

const DOUBLE_CLICK_MS = 500;

const reportLeaving = () => {
  toast.info('離開圖片時還沒處理完。成功的話，新批次會出現在批次清單。');
};

export interface RecordActionsProps {
  batchName: string;
  deletable: boolean;
  imageId: string;
  /** Counts from 1, as the label of the thumbnail does. */
  place: number;
  /** Without it, the record has no picture to save. */
  src?: string;
  /** Hides what a redraw uses, where the height is for the picture. */
  withoutNote?: boolean;
}

const RecordActions = ({
  batchName,
  deletable,
  imageId,
  place,
  src,
  withoutNote = false,
}: RecordActionsProps) => {
  const { client } = useStudio();
  const { batches } = useSnapshot();
  const { error, run, running } = useTask(reportLeaving);
  const { pending: deleting, run: runDeletion } = usePendingOperation();
  const [confirming, setConfirming] = useState(false);
  // The selected picture changes while the dialog is open or closing.
  const [target, setTarget] = useState({ id: imageId, place });
  const asking =
    confirming &&
    batches.some(({ images }) => images.some(({ id }) => id === target.id));
  const busy = running || deleting;
  const [attempt, setAttempt] = useState({ imageId, label: '', place });
  const [redrawnId, setRedrawnId] = useState<string | null>(null);
  const noteId = useId();
  // After a deletion, the place in the message can be that of another picture.
  const keepsPlace = batches.some(
    ({ images }) => images[attempt.place - 1]?.id === attempt.imageId
  );
  const failure = keepsPlace ? error : null;
  const redrawnBatch = keepsPlace
    ? batches.find(({ id }) => id === redrawnId)
    : undefined;

  const start = (event: MouseEvent, label: string, task: () => void) => {
    // The first click of a double click may already have finished its work.
    if (busy || event.detail > 1) return;
    setAttempt({ imageId, label, place });
    setRedrawnId(null);
    task();
  };

  const askDeletion = () => {
    if (busy) return;
    setTarget({ id: imageId, place });
    setConfirming(true);
  };

  const remove = () => {
    if (asking) runDeletion(() => client.deleteImage(target.id));
  };

  const redraw = () =>
    void run(() => client.redrawImage(imageId), setRedrawnId);

  const restore = () =>
    void run(
      async () => {
        // Otherwise the second click of a double click hits a control of the settings.
        const doubleClickOver = new Promise(resolve => {
          setTimeout(resolve, DOUBLE_CLICK_MS);
        });
        const restored = await client.restoreSettings(imageId);
        reportDeletedMenus(
          `從「${batchName}」載回的設定`,
          restored.deletedMenuNames
        );
        await doubleClickOver;
        return restored.batchId;
      },
      batchId =>
        window.history.pushState(
          null,
          '',
          batchHref(batchId, { step: 'settings' })
        )
    );

  return (
    <>
      {/* Above the buttons, which stay under the pointer when it grows. */}
      <div
        className={
          failure || redrawnBatch
            ? 'order-first flex basis-full flex-wrap items-center gap-2.5 text-[0.8rem] leading-relaxed'
            : 'sr-only'
        }
        role='status'
      >
        {failure && (
          <p className='min-w-0 wrap-anywhere text-destructive'>
            {attempt.label}：{failure}
          </p>
        )}
        {redrawnBatch && (
          <>
            <p className='min-w-0 wrap-anywhere'>
              第 {attempt.place} 張已送出重畫，新批次是「{redrawnBatch.name}」。
            </p>
            <Button asChild size='sm' variant='outline'>
              <Link href={batchHref(redrawnBatch.id)}>查看新批次</Link>
            </Button>
          </>
        )}
      </div>
      <Button
        aria-describedby={noteId}
        aria-disabled={busy}
        className='aria-disabled:opacity-50'
        size='lg'
        onClick={event => start(event, `沒有重畫第 ${place} 張`, redraw)}
      >
        重畫
      </Button>
      <Button
        aria-disabled={busy}
        className='aria-disabled:opacity-50'
        size='lg'
        variant='outline'
        onClick={event => start(event, `沒有載回第 ${place} 張的設定`, restore)}
      >
        載回設定
      </Button>
      {src && (
        <Button asChild size='lg' variant='outline'>
          <a download={`${batchName} 第 ${place} 張.png`} href={src}>
            下載 PNG
          </a>
        </Button>
      )}
      {deletable && (
        <Button
          aria-disabled={busy}
          className='ml-auto aria-disabled:opacity-50'
          size='lg'
          variant='destructive'
          onClick={askDeletion}
        >
          刪除圖片
        </Button>
      )}
      <p
        className={
          withoutNote
            ? 'sr-only'
            : 'basis-full text-[0.8rem] text-pretty text-muted-foreground'
        }
        id={noteId}
      >
        重畫使用這份紀錄的提示詞與 LoRA，不重新抽選。
      </p>
      <ConfirmDialog
        confirmLabel='刪除'
        description='圖片與它的紀錄會一起刪除，不能復原。'
        open={asking}
        title={`刪除第 ${target.place} 張圖片？`}
        variant='destructive'
        onConfirm={remove}
        onOpenChange={setConfirming}
      />
    </>
  );
};

export default RecordActions;
