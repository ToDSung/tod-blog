'use client';

import type { Batch, Prompt } from '@/api/types';

import { useRequestedView } from '@/state/useSelectedBatch';

/** The prompt whose settings the user looks at. It is in the URL, as the stage is. */
export const useSelectedPrompt = (batch: Batch, prompts: Prompt[]) => {
  const { promptId } = useRequestedView(batch);

  return {
    selected: prompts.find(({ id }) => id === promptId) ?? prompts.at(0),
    choosePrompt: (next: string) => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('prompt') === next) return;
      params.set('batch', batch.id);
      params.set('prompt', next);
      window.history.replaceState(null, '', `?${params}`);
    },
  };
};
