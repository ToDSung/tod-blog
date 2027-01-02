'use client';

import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@tod-workspace/ui/components/Dialog';
import DropdownMenu, {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@tod-workspace/ui/components/DropdownMenu';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Input from '@tod-workspace/ui/components/Input';
import Progress from '@tod-workspace/ui/components/Progress';
import { cn } from 'cn';
import { EllipsisIcon, PlusIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { flushSync } from 'react-dom';

import type { Batch } from '@/api/types';
import type { FormEvent } from 'react';

import ConfirmDialog from '@/components/ConfirmDialog';
import StatusBadge from '@/components/StatusBadge';
import {
  canBeDeleted,
  completedImages,
  completedInRound,
  formatTime,
  hasEnded,
  progressPercent,
  promptProgress,
  roundTotal,
} from '@/lib/batch';
import { reportDeletedMenus, reportFailure } from '@/lib/feedback';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';
import { batchHref } from '@/state/useSelectedBatch';

const progressText = (batch: Batch) => {
  const { prompts, status } = batch;
  if (status.kind === 'draft') return '尚未送出';
  if (status.kind === 'review') return `${prompts.length} 則提示詞`;
  const progress = promptProgress(batch);
  if (progress) return `${progress.done} / ${progress.total} 則`;
  return hasEnded(status)
    ? `${completedImages(batch)} 張`
    : `${completedInRound(batch)} / ${roundTotal(batch)} 張`;
};

const describeDeletion = (batch: Batch) => {
  const completed = completedImages(batch);
  const lost =
    completed > 0 ? `設定、提示詞與 ${completed} 張圖片` : '設定與提示詞';
  return `${lost}會一起刪除，不能復原。`;
};

export interface BatchListProps {
  selectedId?: string;
}

const BatchList = ({ selectedId }: BatchListProps) => {
  const { client, draftStore } = useStudio();
  const { pending: creating, run: create } = usePendingOperation();
  const { pending: copying, run: copy } = usePendingOperation();
  const { batches, clearsOnExit } = useSnapshot();
  const [renaming, setRenaming] = useState<Batch | null>(null);
  const [deleting, setDeleting] = useState<Batch | null>(null);
  const [returnFocusId, setReturnFocusId] = useState<string>();
  const listId = useId();
  const createId = `${listId}-create`;
  const actionsId = (batchId: string) => `${listId}-actions-${batchId}`;

  const select = (batchId: string) => {
    window.history.pushState(null, '', batchHref(batchId));
  };

  const duplicate = ({ id, name }: Batch) =>
    copy(async () => {
      const { batchId, deletedMenuNames } = await draftStore.duplicate(id);
      reportDeletedMenus(`「${name}」的複本`, deletedMenuNames);
      window.history.pushState(
        null,
        '',
        batchHref(batchId, { step: 'settings' })
      );
    });

  const rename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (!renaming || !name) return;
    reportFailure(client.renameBatch(renaming.id, name));
    setRenaming(null);
  };

  const deletedElsewhere =
    deleting !== null && !batches.some(({ id }) => id === deleting.id);

  const remove = () => {
    if (!deleting || deletedElsewhere) return;
    const index = batches.findIndex(({ id }) => id === deleting.id);
    const neighbour = batches[index + 1] ?? batches[index - 1];
    // The dialog closes in this same event, and must know by then where to return.
    flushSync(() =>
      setReturnFocusId(neighbour ? actionsId(neighbour.id) : createId)
    );
    reportFailure(client.deleteBatch(deleting.id));
  };

  return (
    <aside
      aria-label='批次清單'
      className='flex min-h-0 w-60 shrink-0 flex-col gap-3'
    >
      <Button
        className='mx-1 mt-1'
        disabled={creating}
        id={createId}
        variant='outline'
        onClick={() => create(() => client.createBatch().then(select))}
      >
        <PlusIcon />
        新批次
      </Button>
      <ul className='flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-1'>
        {batches.map(batch => {
          const { createdAt, id, name, status } = batch;
          const percent = progressPercent(batch);
          return (
            <li
              key={id}
              className={cn(
                'relative rounded-lg',
                id === selectedId ? 'bg-accent' : 'hover:bg-muted/50'
              )}
            >
              <button
                aria-current={id === selectedId ? 'true' : undefined}
                className='flex w-full cursor-pointer flex-col gap-1.5 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring'
                type='button'
                onClick={() => select(id)}
              >
                <span className='flex w-full items-center gap-2 pr-7'>
                  <span
                    className='min-w-0 flex-1 truncate text-sm font-medium'
                    title={name}
                  >
                    {name}
                  </span>
                  <StatusBadge status={status} />
                </span>
                {percent !== null && (
                  <Progress
                    aria-label={`${name}的進度`}
                    className='bg-input'
                    value={percent}
                  />
                )}
                <span className='text-xs text-muted-foreground tabular-nums'>
                  {progressText(batch)}，{formatTime(createdAt)}
                </span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton
                    aria-label={`「${name}」的操作`}
                    className='absolute top-1 right-1'
                    id={actionsId(id)}
                    size='sm'
                    variant='ghost'
                  >
                    <EllipsisIcon />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  <DropdownMenuItem
                    onSelect={() => {
                      setReturnFocusId(actionsId(id));
                      setRenaming(batch);
                    }}
                  >
                    改名
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={copying}
                    onClick={event => {
                      // The first click of a double click may already have finished its copy.
                      if (event.detail > 1) event.preventDefault();
                    }}
                    onSelect={() => duplicate(batch)}
                  >
                    複製
                  </DropdownMenuItem>
                  {canBeDeleted(status) && (
                    <DropdownMenuItem
                      variant='destructive'
                      onSelect={() => {
                        setReturnFocusId(actionsId(id));
                        setDeleting(batch);
                      }}
                    >
                      刪除
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
      {clearsOnExit && (
        <p className='px-3.5 text-xs leading-relaxed text-pretty text-muted-foreground'>
          關閉 server 時會清除批次與圖片。
        </p>
      )}

      <Dialog
        open={renaming !== null}
        onOpenChange={open => !open && setRenaming(null)}
      >
        <DialogContent
          aria-describedby={undefined}
          showCloseButton={false}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (returnFocusId) document.getElementById(returnFocusId)?.focus();
          }}
        >
          <form className='grid gap-4' onSubmit={rename}>
            <DialogHeader>
              <DialogTitle>改名</DialogTitle>
            </DialogHeader>
            <Input
              aria-label='批次名稱'
              defaultValue={renaming?.name}
              name='name'
              required
            />
            <DialogFooter>
              <DialogClose asChild>
                <Button type='button' variant='outline'>
                  返回
                </Button>
              </DialogClose>
              <Button type='submit'>儲存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        confirmLabel='刪除'
        description={deleting ? describeDeletion(deleting) : ''}
        open={deleting !== null && !deletedElsewhere}
        returnFocusId={deletedElsewhere ? createId : returnFocusId}
        title={`刪除「${deleting?.name ?? ''}」？`}
        variant='destructive'
        onConfirm={remove}
        onOpenChange={open => !open && setDeleting(null)}
      />
    </aside>
  );
};

export default BatchList;
