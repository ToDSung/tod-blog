'use client';

import { useSearchParams } from 'next/navigation';

import type { Batch, Stage } from '@/api/types';
import type { Step } from '@/state/steps';

import { STEPS } from '@/state/steps';
import { useSnapshot } from '@/state/StudioProvider';

/** What the user looks at in a batch. It is in the URL, so that the way back leads to it. */
export interface BatchView {
  promptId?: string;
  stage?: Stage;
  step?: Step;
}

const hrefOf = (
  path: string,
  batchId?: string,
  { promptId, stage, step }: BatchView = {},
  menuId?: string
) => {
  const params = new URLSearchParams();
  if (batchId) params.set('batch', batchId);
  if (step) params.set('step', step);
  if (promptId) params.set('prompt', promptId);
  if (stage === 'second') params.set('stage', stage);
  if (menuId) params.set('menu', menuId);
  return params.size > 0 ? `${path}?${params}` : path;
};

export const batchHref = (batchId?: string, view?: BatchView) =>
  hrefOf('/', batchId, view);

export const lorasHref = (
  batchId?: string,
  view?: BatchView,
  menuId?: string
) => hrefOf('/loras', batchId, view, menuId);

/** The batch in the URL, or the first one when the URL names none that exists. */
export const useSelectedBatch = () => {
  const { batches } = useSnapshot();
  const batchId = useSearchParams().get('batch');
  return batches.find(({ id }) => id === batchId) ?? batches.at(0);
};

/**
 * Belongs to the batch in the URL, which may be gone. The batch may have its
 * second stage off, and may have lost the prompt.
 */
export const useRequestedView = (batch?: Batch): BatchView => {
  const params = useSearchParams();
  if (!batch || params.get('batch') !== batch.id) return {};
  return {
    promptId: params.get('prompt') ?? undefined,
    stage: params.get('stage') === 'second' ? 'second' : 'first',
    step: STEPS.find(step => step === params.get('step')),
  };
};
