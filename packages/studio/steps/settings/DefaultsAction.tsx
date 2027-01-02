'use client';

import Button from '@tod-workspace/ui/components/Button';
import { toast } from '@tod-workspace/ui/components/Toaster';

import type { Batch } from '@/api/types';

import { useBatchDraft } from '@/state/useBatchDraft';

export interface DefaultsActionProps {
  batch: Batch;
}

const DefaultsAction = ({ batch }: DefaultsActionProps) => {
  const { defaultsError, saveAsDefaults, savingDefaults } =
    useBatchDraft(batch);

  const save = async () => {
    if (await saveAsDefaults()) {
      toast.success('已存成新批次的預設值', { id: 'defaults-saved' });
    }
  };

  return (
    <>
      <Button
        aria-disabled={savingDefaults}
        className='aria-disabled:opacity-50'
        size='lg'
        variant='outline'
        onClick={() => void save()}
      >
        存成新批次的預設值
      </Button>
      <p
        className={
          defaultsError
            ? 'max-w-[40ic] min-w-0 text-[0.8rem] leading-relaxed text-pretty wrap-anywhere text-destructive'
            : 'sr-only'
        }
        role='status'
      >
        {defaultsError && `沒有存成預設值：${defaultsError}`}
      </p>
    </>
  );
};

export default DefaultsAction;
