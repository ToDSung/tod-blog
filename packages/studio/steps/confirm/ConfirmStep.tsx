'use client';

import Button from '@tod-workspace/ui/components/Button';
import Card from '@tod-workspace/ui/components/Card';
import Progress from '@tod-workspace/ui/components/Progress';
import { cn } from 'cn';
import { PlusIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { Batch, Prompt } from '@/api/types';

import ConfirmDialog from '@/components/ConfirmDialog';
import ImageTotal from '@/components/ImageTotal';
import Pane from '@/components/Pane';
import RunActions from '@/components/RunActions';
import StatusBadge from '@/components/StatusBadge';
import {
  batchAhead,
  hasEnded,
  pendingWork,
  placeOfPrompt,
  promptProgress,
  settingsOfPrompt,
  statusWork,
} from '@/lib/batch';
import { STATUS_LABEL } from '@/lib/labels';
import { useSnapshot } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useSelectedPrompt } from '@/state/useSelectedPrompt';
import GroupSettings from '@/steps/confirm/GroupSettings';
import PromptRow from '@/steps/confirm/PromptRow';
import { describeCancel } from '@/steps/images/describeCancel';

const statusText = (batch: Batch, ahead?: Batch) => {
  const { prompts, settings, status } = batch;
  if (status.kind === 'review') {
    return '可以修改、刪除、重新產生或新增提示詞，也可以調整每一組的設定。';
  }
  if (hasEnded(status)) {
    return '可以修改提示詞與每一組的設定再畫，新的圖片會加在既有的圖片後面。';
  }
  const pending = pendingWork(status);
  const count = promptProgress(batch);
  const stopped = status.kind === 'interrupted' ? `${status.reason}。` : '';
  if (pending?.work !== 'prompts' || !count) {
    return `${stopped}提示詞已經確認，這一輪結束後才能再調整。`;
  }
  const place = placeOfPrompt(prompts, pending.regeneratingId);
  const next =
    !place && settings.drawAfterPrompts ? '全部產生後自動開始生圖。' : '';
  if (status.kind === 'queued') {
    const waiting = ahead ? `排在「${ahead.name}」後面` : '等待引擎';
    return place
      ? `${waiting}，輪到時重新產生第 ${place} 則。`
      : `${waiting}，輪到時開始產生提示詞。${next}`;
  }
  const progress = place
    ? `重新產生第 ${place} 則，已完成 ${count.done} 則，共 ${count.total} 則。`
    : `已產生 ${count.done} 則，共 ${count.total} 則。${next}`;
  if (status.kind === 'paused') return `資源不足，已暫停。${progress}`;
  return `${stopped}${progress}`;
};

const describeBlock = (prompts: Prompt[]) => {
  if (prompts.length === 0) {
    return '清單是空的，新增一則提示詞後才能開始生圖。';
  }
  const blank = prompts.findIndex(({ text }) => text.trim() === '');
  return blank === -1
    ? null
    : `第 ${blank + 1} 則是空白，填寫或刪除後才能開始生圖。`;
};

export interface ConfirmStepProps {
  batch: Batch;
  onBackToBase: () => void;
}

const ConfirmStep = ({ batch, onBackToBase }: ConfirmStepProps) => {
  const snapshot = useSnapshot();
  const {
    changePrompts,
    prompts,
    promptsEditable: editable,
    regenerate,
    scope,
    settings,
    submit,
  } = useBatchDraft(batch);
  const { choosePrompt, selected } = useSelectedPrompt(batch, prompts);
  const [replacing, setReplacing] = useState<Prompt | null>(null);
  const [replaced, setReplaced] = useState<{
    id: string;
    place: number;
  } | null>(null);
  const [deleting, setDeleting] = useState({ id: '', index: 0 });
  const [asking, setAsking] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const baseId = useId();
  const { status } = batch;
  const reviewing = status.kind === 'review';
  const drawable = scope !== 'nothing';
  const progress = promptProgress(batch);
  const pending = pendingWork(status);
  const regeneratingId =
    pending?.work === 'prompts' ? pending.regeneratingId : null;

  // The old text tells a finished regeneration from a cancelled one.
  const regenerating = prompts.find(({ id }) => id === regeneratingId);
  if (regenerating && replacing?.id !== regenerating.id) {
    setReplacing(regenerating);
    setReplaced(null);
  }
  if (!regeneratingId && replacing) {
    const place = placeOfPrompt(prompts, replacing.id);
    setReplacing(null);
    if (reviewing && place && prompts[place - 1].text !== replacing.text) {
      setReplaced({ id: replacing.id, place });
    }
  }

  // Otherwise the question would come back once the batch is unlocked.
  if (asking && !editable) setAsking(false);

  const rowId = (promptId: string) => `${baseId}-row-${promptId}`;
  const fieldId = (promptId: string) => `${baseId}-text-${promptId}`;
  const deleteId = (promptId: string) => `${baseId}-delete-${promptId}`;
  const lastPromptId = `${baseId}-last`;
  const replacedFieldId = replaced && fieldId(replaced.id);

  // The button that changed the status is often gone afterwards.
  useEffect(() => {
    const active = document.activeElement;
    if (active !== document.body && active !== headingRef.current) return;
    if (replacedFieldId) document.getElementById(replacedFieldId)?.focus();
    else headingRef.current?.focus({ preventScroll: true });
  }, [replacedFieldId, status.kind]);

  // The way here can lead to a prompt further down.
  const [openedRowId] = useState(() => selected && rowId(selected.id));
  useEffect(() => {
    if (!openedRowId) return;
    document.getElementById(openedRowId)?.scrollIntoView({ block: 'nearest' });
  }, [openedRowId]);

  const add = () => {
    const id = crypto.randomUUID();
    flushSync(() =>
      changePrompts([...prompts, { id, settings: null, text: '' }])
    );
    document.getElementById(fieldId(id))?.focus();
  };

  const remove = () => {
    const index = prompts.findIndex(({ id }) => id === deleting.id);
    const neighbour = prompts[index + 1] ?? prompts[index - 1];
    changePrompts(prompts.filter(({ id }) => id !== deleting.id));
    if (neighbour) choosePrompt(neighbour.id);
  };

  const focusAfterDialog =
    prompts.find(({ id }) => id === deleting.id) ??
    prompts.at(Math.min(deleting.index, prompts.length - 1));

  const blockedReason = describeBlock(prompts);
  const counts = prompts.map(
    ({ id }) => settingsOfPrompt({ prompts, settings }, id).imagesPerPrompt
  );
  const [firstCount = settings.imagesPerPrompt] = counts;

  const footer = drawable ? (
    <>
      <Button
        aria-disabled={!editable}
        className='aria-disabled:opacity-50'
        disabled={blockedReason !== null}
        size='lg'
        onClick={() => void submit({ work: 'images', promptIds: null })}
      >
        確認並開始生圖
      </Button>
      <Button size='lg' variant='outline' onClick={onBackToBase}>
        回到基座
      </Button>
      <p
        className={blockedReason ? 'text-[0.8rem] text-warning' : 'sr-only'}
        role='status'
      >
        {blockedReason}
      </p>
      <ImageTotal
        batchId={batch.id}
        imagesPerPrompt={
          counts.every(count => count === firstCount) ? firstCount : null
        }
        prompts={counts.length}
        total={counts.reduce((sum, count) => sum + count, 0)}
      />
    </>
  ) : (
    status.kind !== 'generating' &&
    statusWork(status) && (
      <>
        <RunActions batch={batch} />
        <p className='text-[0.8rem] text-muted-foreground'>
          {describeCancel(batch)}
        </p>
      </>
    )
  );

  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4'>
        <Pane label='提示詞'>
          <div className='flex flex-col gap-2'>
            <div className='flex items-center gap-2.5'>
              <h2
                ref={headingRef}
                className='text-base font-semibold outline-none'
                tabIndex={-1}
              >
                提示詞
              </h2>
              <StatusBadge status={status} />
            </div>
            <p className='text-[0.8rem] text-pretty text-muted-foreground'>
              {statusText(batch, batchAhead(snapshot, batch.id))}
            </p>
            <p aria-live='polite' className='sr-only'>
              {replaced
                ? `第 ${replaced.place} 則已重新產生。`
                : `批次的狀態是「${STATUS_LABEL[status.kind]}」。`}
            </p>
            {progress && (
              <Progress
                aria-label='產生提示詞的進度'
                value={(progress.done / progress.total) * 100}
              />
            )}
          </div>

          {prompts.length > 0 && (
            <ol
              aria-label='提示詞清單'
              className='-mx-2.5 flex flex-col gap-1.5'
            >
              {prompts.map((prompt, index) => {
                const { id, text } = prompt;
                const place = index + 1;
                const isSelected = id === selected?.id;
                return (
                  <li
                    key={id}
                    className={cn(
                      'grid scroll-m-4 grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-2 gap-y-1 rounded-lg px-2.5 py-2',
                      isSelected ? 'bg-accent' : 'hover:bg-muted/50'
                    )}
                    id={rowId(id)}
                    onClick={() => choosePrompt(id)}
                  >
                    <span className='pt-2 text-sm text-muted-foreground tabular-nums'>
                      {place}
                    </span>
                    {drawable ? (
                      <PromptRow
                        deleteId={deleteId(id)}
                        deleteRefusalId={
                          prompts.length === 1 ? lastPromptId : undefined
                        }
                        editable={editable}
                        fieldId={fieldId(id)}
                        place={place}
                        regenerated={replaced?.id === id}
                        text={text}
                        onChange={next =>
                          changePrompts(
                            prompts.with(index, { ...prompt, text: next })
                          )
                        }
                        onDelete={() => {
                          setDeleting({ id, index });
                          setAsking(true);
                        }}
                        onFocus={() => choosePrompt(id)}
                        onRegenerate={
                          reviewing ? () => void regenerate(id) : undefined
                        }
                      />
                    ) : (
                      <p className='col-span-2 max-w-[40ic] py-1.5 text-sm leading-relaxed text-pretty'>
                        {text}
                      </p>
                    )}
                    <button
                      aria-label={`第 ${place} 組：${prompt.settings ? '獨立設定' : '跟隨基座'}`}
                      aria-pressed={isSelected}
                      className={cn(
                        'col-start-2 cursor-pointer justify-self-start rounded-sm text-[0.8rem] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        prompt.settings ? 'text-info' : 'text-muted-foreground'
                      )}
                      type='button'
                    >
                      {prompt.settings ? '獨立設定' : '跟隨基座'}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {drawable && (
            <div className='ml-7 flex items-center gap-2.5'>
              <Button
                disabled={!editable}
                size='sm'
                variant='outline'
                onClick={add}
              >
                <PlusIcon />
                新增一則
              </Button>
              {prompts.length === 1 && (
                <p
                  className='text-[0.8rem] text-muted-foreground'
                  id={lastPromptId}
                >
                  至少要保留一則，所以不能刪除。
                </p>
              )}
            </div>
          )}
        </Pane>
        {selected ? (
          <GroupSettings key={selected.id} batch={batch} prompt={selected} />
        ) : (
          <Pane label='這一組的設定'>
            <p className='text-sm text-muted-foreground'>
              有提示詞後，可以在這裡調整每一組的設定。
            </p>
          </Pane>
        )}
      </div>
      {footer && (
        <Card className='shrink-0 flex-row flex-wrap items-center gap-2.5 px-4.5 py-3'>
          {footer}
        </Card>
      )}

      <ConfirmDialog
        confirmLabel='刪除'
        description='刪除後不能復原。'
        open={asking}
        returnFocusId={focusAfterDialog && deleteId(focusAfterDialog.id)}
        title={`刪除第 ${deleting.index + 1} 則提示詞？`}
        variant='destructive'
        onConfirm={remove}
        onOpenChange={setAsking}
      />
    </div>
  );
};

export default ConfirmStep;
