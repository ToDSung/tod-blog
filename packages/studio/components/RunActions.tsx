'use client';

import Button from '@tod-workspace/ui/components/Button';
import { useState } from 'react';

import type { Batch } from '@/api/types';

import { statusWork } from '@/lib/batch';
import { useStudio } from '@/state/StudioProvider';
import { useTask } from '@/state/useTask';

export interface RunActionsProps {
  batch: Batch;
}

const RunActions = ({ batch }: RunActionsProps) => {
  const { client } = useStudio();
  const { error, run, running } = useTask();
  const [attempt, setAttempt] = useState('');
  const { id, status } = batch;
  if (!statusWork(status)) return null;

  const start = (label: string, operation: () => Promise<void>) => {
    setAttempt(label);
    void run(operation, () => {});
  };

  return (
    <div className='flex min-w-0 items-center gap-2'>
      {error && (
        <p
          className='min-w-0 text-[0.8rem] leading-relaxed text-pretty wrap-anywhere text-destructive'
          role='alert'
        >
          {attempt}：{error}
        </p>
      )}
      {status.kind === 'interrupted' && (
        <Button
          disabled={running}
          onClick={() => start('沒有繼續', () => client.resumeBatch(id))}
        >
          繼續批次
        </Button>
      )}
      <Button
        disabled={running}
        variant='destructive'
        onClick={() => start('沒有取消', () => client.cancelBatch(id))}
      >
        取消批次
      </Button>
    </div>
  );
};

export default RunActions;
