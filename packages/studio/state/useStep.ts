'use client';

import { useEffect, useRef } from 'react';

import type { Batch, BatchSettings } from '@/api/types';
import type { Step, StepView } from '@/state/steps';

import { completedImages } from '@/lib/batch';
import { followStep, resolveStep } from '@/state/steps';
import {
  batchHref,
  useRequestedStage,
  useRequestedStep,
} from '@/state/useSelectedBatch';

/** Keeps the URL on the batch and on a step that the batch can open. */
export const useStep = (
  batch: Batch,
  promptMode: BatchSettings['promptMode']
) => {
  const { id, status } = batch;
  const requested = useRequestedStep(batch);
  const stage = useRequestedStage(batch);
  const hasImages = completedImages(batch) > 0;
  const view: StepView = { hasImages, promptMode, status };
  const step = resolveStep(requested, view);
  const previous = useRef<{ id: string; step: Step; view: StepView }>(null);

  useEffect(() => {
    const before = previous.current;
    const after: StepView = { hasImages, promptMode, status };
    const next =
      before?.id === id && before.step === requested
        ? followStep(before.step, before.view, after)
        : step;
    previous.current = { id, step: next, view: after };
    if (next !== requested) {
      window.history.replaceState(null, '', batchHref(id, next, stage));
    }
  }, [hasImages, id, promptMode, status, requested, stage, step]);

  return { step, view };
};
