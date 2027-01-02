'use client';

import { toast } from '@tod-workspace/ui/components/Toaster';
import { useEffect } from 'react';

import type { Batch } from '@/api/types';
import type { useBatchDraft } from '@/state/useBatchDraft';

import { followFirstStage } from '@/lib/modelSets';
import { useSnapshot, useStudio } from '@/state/StudioProvider';

/** Repairs the settings whose model sets stopped fitting since they were saved or drawn. */
export const useFittingSecondStage = (
  { id, name }: Batch,
  {
    editable,
    prompts,
    promptsEditable,
    settings,
  }: ReturnType<typeof useBatchDraft>
) => {
  const { draftStore } = useStudio();
  const { modelSets } = useSnapshot();

  useEffect(() => {
    const base = editable ? followFirstStage(settings, modelSets) : null;
    const notes = base ? [base.note] : [];
    const repaired = prompts.map((prompt, index) => {
      const { settings: own } = prompt;
      const followed =
        promptsEditable && own ? followFirstStage(own, modelSets) : null;
      if (!own || !followed) return prompt;
      notes.push(`第 ${index + 1} 組：${followed.note}`);
      return {
        ...prompt,
        settings: { ...own, secondStage: followed.secondStage },
      };
    });
    if (notes.length === 0) return;
    draftStore.change(id, {
      ...(base && { settings: { secondStage: base.secondStage } }),
      ...(notes.length > (base ? 1 : 0) && { prompts: repaired }),
    });
    toast.warning(`「${name}」的雙採樣設定已改變`, {
      id: `second-stage-${id}`,
      action: { label: '知道了', onClick: () => {} },
      description: notes.join('\n'),
      duration: Infinity,
    });
  }, [
    draftStore,
    editable,
    id,
    modelSets,
    name,
    prompts,
    promptsEditable,
    settings,
  ]);
};
