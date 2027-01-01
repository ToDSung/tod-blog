'use client';

import Button from '@tod-workspace/ui/components/Button';
import Progress from '@tod-workspace/ui/components/Progress';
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
  pendingWork,
  promptProgress,
  statusWork,
} from '@/lib/batch';
import { STATUS_LABEL } from '@/lib/labels';
import { useSnapshot } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';
import PromptRow from '@/steps/confirm/PromptRow';
import { describeCancel } from '@/steps/generate/describeCancel';

const statusText = (batch: Batch, ahead?: Batch) => {
  const { prompts, status } = batch;
  if (status.kind === 'review') return '可以修改、刪除、重新產生或新增提示詞。';
  const pending = pendingWork(status);
  const count = promptProgress(batch);
  const stopped = status.kind === 'interrupted' ? `${status.reason}。` : '';
  if (pending?.work !== 'prompts' || !count) {
    return `${stopped}提示詞已經確認，只能查看。`;
  }
  const place =
    prompts.findIndex(({ id }) => id === pending.regeneratingId) + 1;
  if (status.kind === 'queued') {
    const waiting = ahead ? `排在「${ahead.name}」後面` : '等待引擎';
    return place
      ? `${waiting}，輪到時重新產生第 ${place} 則。`
      : `${waiting}，輪到時開始產生提示詞。`;
  }
  const progress = place
    ? `重新產生第 ${place} 則，已完成 ${count.done} 則，共 ${count.total} 則。`
    : `已產生 ${count.done} 則，共 ${count.total} 則。`;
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
  onBackToSettings: () => void;
}

const ConfirmStep = ({ batch, onBackToSettings }: ConfirmStepProps) => {
  const snapshot = useSnapshot();
  const { changePrompts, editable, prompts, regenerate, settings, submit } =
    useBatchDraft(batch);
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
    const index = prompts.findIndex(({ id }) => id === replacing.id);
    setReplacing(null);
    if (reviewing && index !== -1 && prompts[index].text !== replacing.text) {
      setReplaced({ id: replacing.id, place: index + 1 });
    }
  }

  // Otherwise the question would come back once the batch is unlocked.
  if (asking && !editable) setAsking(false);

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

  const add = () => {
    const id = crypto.randomUUID();
    flushSync(() => changePrompts([...prompts, { id, text: '' }]));
    document.getElementById(fieldId(id))?.focus();
  };

  const focusAfterDialog =
    prompts.find(({ id }) => id === deleting.id) ??
    prompts.at(Math.min(deleting.index, prompts.length - 1));

  const blockedReason = describeBlock(prompts);

  const footer = reviewing ? (
    <>
      <Button
        aria-disabled={!editable}
        className='aria-disabled:opacity-50'
        disabled={blockedReason !== null}
        size='lg'
        onClick={() => void submit('images')}
      >
        確認並開始生圖
      </Button>
      <Button size='lg' variant='outline' onClick={onBackToSettings}>
        回到設定
      </Button>
      <p
        className={blockedReason ? 'text-[0.8rem] text-warning' : 'sr-only'}
        role='status'
      >
        {blockedReason}
      </p>
      <ImageTotal batch={{ ...batch, prompts, settings }} />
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
    <Pane
      className='w-full max-w-3xl flex-1'
      footer={footer}
      label='確認提示詞'
    >
      <div className='flex flex-col gap-2'>
        <div className='flex items-center gap-2.5'>
          <h2
            ref={headingRef}
            className='text-base font-semibold outline-none'
            tabIndex={-1}
          >
            確認提示詞
          </h2>
          <StatusBadge status={status} />
        </div>
        <p className='text-[0.8rem] text-muted-foreground'>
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
        <ol aria-label='提示詞清單' className='flex flex-col gap-4'>
          {prompts.map(({ id, text }, index) => (
            <li
              key={id}
              className='grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-2'
            >
              <span className='pt-2 text-sm text-muted-foreground tabular-nums'>
                {index + 1}
              </span>
              {reviewing ? (
                <PromptRow
                  deleteId={deleteId(id)}
                  deleteRefusalId={
                    prompts.length === 1 ? lastPromptId : undefined
                  }
                  editable={editable}
                  fieldId={fieldId(id)}
                  place={index + 1}
                  regenerated={replaced?.id === id}
                  text={text}
                  onChange={next =>
                    changePrompts(prompts.with(index, { id, text: next }))
                  }
                  onDelete={() => {
                    setDeleting({ id, index });
                    setAsking(true);
                  }}
                  onRegenerate={() => void regenerate(id)}
                />
              ) : (
                <p className='max-w-[40ic] py-1.5 text-sm leading-relaxed text-pretty'>
                  {text}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {reviewing && (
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

      <ConfirmDialog
        confirmLabel='刪除'
        description='刪除後不能復原。'
        open={asking}
        returnFocusId={focusAfterDialog && deleteId(focusAfterDialog.id)}
        title={`刪除第 ${deleting.index + 1} 則提示詞？`}
        variant='destructive'
        onConfirm={() =>
          changePrompts(prompts.filter(({ id }) => id !== deleting.id))
        }
        onOpenChange={setAsking}
      />
    </Pane>
  );
};

export default ConfirmStep;
