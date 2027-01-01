'use client';

import { useSearchParams } from 'next/navigation';

import type { Batch, Stage } from '@/api/types';
import type { Step } from '@/state/steps';

import { STEPS } from '@/state/steps';
import { useSnapshot } from '@/state/StudioProvider';

export const batchHref = (batchId?: string, step?: Step, stage?: Stage) => {
  const params = new URLSearchParams();
  if (batchId) params.set('batch', batchId);
  if (step) params.set('step', step);
  if (stage === 'second') params.set('stage', stage);
  return params.size > 0 ? `/?${params}` : '/';
};

/** Keeps the step and the stage, so that the way back leads to them. */
export const lorasHref = (
  batchId?: string,
  step?: Step,
  stage?: Stage,
  menuId?: string
) => {
  const params = new URLSearchParams();
  if (batchId) params.set('batch', batchId);
  if (step) params.set('step', step);
  if (stage === 'second') params.set('stage', stage);
  if (menuId) params.set('menu', menuId);
  return params.size > 0 ? `/loras?${params}` : '/loras';
};

/** The batch in the URL, or the first one when the URL names none that exists. */
export const useSelectedBatch = () => {
  const { batches } = useSnapshot();
  const batchId = useSearchParams().get('batch');
  return batches.find(({ id }) => id === batchId) ?? batches.at(0);
};

/** The step in the URL belongs to the batch in the URL, which may be gone. */
export const useRequestedStep = (batch?: Batch) => {
  const params = useSearchParams();
  if (!batch || params.get('batch') !== batch.id) return undefined;
  return STEPS.find(step => step === params.get('step'));
};

/** Like the step. The batch may have its second stage off. */
export const useRequestedStage = (batch?: Batch): Stage => {
  const params = useSearchParams();
  const isSecond =
    params.get('batch') === batch?.id && params.get('stage') === 'second';
  return isSecond ? 'second' : 'first';
};
