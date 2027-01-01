'use client';

import Button from '@tod-workspace/ui/components/Button';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Progress from '@tod-workspace/ui/components/Progress';
import Textarea from '@tod-workspace/ui/components/Textarea';
import { PlusIcon, RefreshCwIcon, XIcon } from 'lucide-react';

import type { Batch } from '@/api/types';

import ImageTotal from '@/components/ImageTotal';
import Pane from '@/components/Pane';
import RunActions from '@/components/RunActions';
import StatusBadge from '@/components/StatusBadge';
import { pendingWork, promptProgress, statusWork } from '@/lib/batch';
import { notifyUnfinished } from '@/lib/feedback';
import { useBatchDraft } from '@/state/useBatchDraft';

const statusText = (batch: Batch) => {
  const { prompts, status } = batch;
  if (status.kind === 'review') return '可以修改、刪除、重新產生或新增提示詞。';
  const pending = pendingWork(status);
  const count = promptProgress(batch);
  if (pending?.work !== 'prompts' || !count) {
    return '提示詞已經確認，只能查看。';
  }
  const place =
    prompts.findIndex(({ id }) => id === pending.regeneratingId) + 1;
  const progress = place
    ? `重新產生第 ${place} 則，已完成 ${count.done} 則，共 ${count.total} 則。`
    : `已產生 ${count.done} 則，共 ${count.total} 則。`;
  if (status.kind === 'queued') {
    return place
      ? `等待引擎，輪到時重新產生第 ${place} 則。`
      : '等待引擎，輪到時開始產生提示詞。';
  }
  if (status.kind === 'interrupted') return `${status.reason}。${progress}`;
  return progress;
};

export interface ConfirmStepProps {
  batch: Batch;
  onBackToSettings: () => void;
}

const ConfirmStep = ({ batch, onBackToSettings }: ConfirmStepProps) => {
  const { editable, prompts, settings, submit } = useBatchDraft(batch);
  const { status } = batch;
  const reviewing = status.kind === 'review';
  const progress = promptProgress(batch);

  const footer = reviewing ? (
    <>
      <Button
        disabled={!editable || prompts.length === 0}
        size='lg'
        onClick={() => void submit('images')}
      >
        確認並開始生圖
      </Button>
      <Button size='lg' variant='outline' onClick={onBackToSettings}>
        回到設定
      </Button>
      <ImageTotal batch={{ ...batch, prompts, settings }} />
    </>
  ) : (
    status.kind !== 'generating' &&
    statusWork(status) && <RunActions batch={batch} />
  );

  return (
    <Pane
      className='w-full max-w-3xl flex-1'
      footer={footer}
      label='確認提示詞'
    >
      <div className='flex flex-col gap-2'>
        <div className='flex items-center gap-2.5'>
          <h2 className='text-base font-semibold'>確認提示詞</h2>
          <StatusBadge status={status} />
        </div>
        <p className='text-[0.8rem] text-muted-foreground'>
          {statusText(batch)}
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
                <>
                  <Textarea
                    aria-label={`第 ${index + 1} 則提示詞`}
                    className='leading-relaxed'
                    disabled={!editable}
                    value={text}
                    onChange={notifyUnfinished}
                  />
                  <div className='flex flex-col'>
                    <IconButton
                      aria-label={`重新產生第 ${index + 1} 則`}
                      disabled={!editable}
                      size='sm'
                      variant='ghost'
                      onClick={notifyUnfinished}
                    >
                      <RefreshCwIcon />
                    </IconButton>
                    <IconButton
                      aria-label={`刪除第 ${index + 1} 則`}
                      disabled={!editable}
                      size='sm'
                      variant='ghost'
                      onClick={notifyUnfinished}
                    >
                      <XIcon />
                    </IconButton>
                  </div>
                </>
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
        <Button
          className='ml-7 w-fit'
          disabled={!editable}
          size='sm'
          variant='outline'
          onClick={notifyUnfinished}
        >
          <PlusIcon />
          新增一則
        </Button>
      )}
    </Pane>
  );
};

export default ConfirmStep;
