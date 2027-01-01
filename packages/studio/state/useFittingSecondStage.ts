'use client';

import { toast } from '@tod-workspace/ui/components/Toaster';
import { useEffect } from 'react';

import type { Batch } from '@/api/types';
import type { useBatchDraft } from '@/state/useBatchDraft';

import { followFirstStage } from '@/lib/modelSets';
import { useSnapshot, useStudio } from '@/state/StudioProvider';

/** Repairs a batch whose model sets stopped fitting since it was saved or drawn. */
export const useFittingSecondStage = (
  { id, name }: Batch,
  { editable, settings }: ReturnType<typeof useBatchDraft>
) => {
  const { draftStore } = useStudio();
  const { modelSets } = useSnapshot();

  useEffect(() => {
    const followed = editable && followFirstStage(settings, modelSets);
    if (!followed) return;
    draftStore.change(id, { settings: { secondStage: followed.secondStage } });
    toast.warning(`「${name}」的雙採樣設定已改變`, {
      id: `second-stage-${id}`,
      action: { label: '知道了', onClick: () => {} },
      description: followed.note,
      duration: Infinity,
    });
  }, [draftStore, editable, id, modelSets, name, settings]);
};
