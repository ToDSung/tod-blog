'use client';

import type { Batch, BatchSettings, Stage } from '@/api/types';

import { useRequestedStage } from '@/state/useSelectedBatch';

/** The stage that the user looks at. It is in the URL, so every screen shows the same. */
export const useStage = (
  batch: Batch,
  { secondStage }: Pick<BatchSettings, 'secondStage'>
) => {
  const requested = useRequestedStage(batch);

  return {
    stage: secondStage.enabled ? requested : 'first',
    chooseStage: (next: Stage) => {
      const params = new URLSearchParams(window.location.search);
      params.set('batch', batch.id);
      if (next === 'second') params.set('stage', next);
      else params.delete('stage');
      window.history.replaceState(null, '', `?${params}`);
    },
  };
};
