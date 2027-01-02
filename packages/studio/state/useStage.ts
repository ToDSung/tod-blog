'use client';

import type { Batch, ImageSettings, Stage } from '@/api/types';

import { useRequestedView } from '@/state/useSelectedBatch';

/** The stage that the user looks at. It is in the URL, so every screen shows the same. */
export const useStage = (
  batch: Batch,
  { secondStage }: Pick<ImageSettings, 'secondStage'>
) => {
  const { stage: requested = 'first' } = useRequestedView(batch);
  const stage: Stage = secondStage.enabled ? requested : 'first';

  return {
    stage,
    chooseStage: (next: Stage) => {
      const params = new URLSearchParams(window.location.search);
      params.set('batch', batch.id);
      if (next === 'second') params.set('stage', next);
      else params.delete('stage');
      window.history.replaceState(null, '', `?${params}`);
    },
  };
};
