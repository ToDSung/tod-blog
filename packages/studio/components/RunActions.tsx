'use client';

import Button from '@tod-workspace/ui/components/Button';

import type { Batch } from '@/api/types';

import { statusWork } from '@/lib/batch';
import { useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';

export interface RunActionsProps {
  batch: Batch;
}

const RunActions = ({ batch }: RunActionsProps) => {
  const { client } = useStudio();
  const { pending, run } = usePendingOperation();
  const { id, status } = batch;
  if (!statusWork(status)) return null;

  return (
    <div className='flex shrink-0 gap-2'>
      {status.kind === 'interrupted' && (
        <Button
          disabled={pending}
          onClick={() => run(() => client.resumeBatch(id))}
        >
          繼續批次
        </Button>
      )}
      <Button
        disabled={pending}
        variant='destructive'
        onClick={() => run(() => client.cancelBatch(id))}
      >
        取消批次
      </Button>
    </div>
  );
};

export default RunActions;
