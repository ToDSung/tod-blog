'use client';

import { useEffect, useRef } from 'react';

import type { Batch, BatchSettings } from '@/api/types';
import type { Step, StepView } from '@/state/steps';

import { followStep, resolveStep } from '@/state/steps';
import { batchHref, useRequestedView } from '@/state/useSelectedBatch';

/** Keeps the URL on the batch and on a step that the batch can open. */
export const useStep = (
  batch: Batch,
  promptMode: BatchSettings['promptMode']
) => {
  const { id, status } = batch;
  const { promptId, stage, step: requested } = useRequestedView(batch);
  const view: StepView = { promptMode, status };
  const step = resolveStep(requested, view);
  const previous = useRef<{ id: string; step: Step; view: StepView }>(null);

  useEffect(() => {
    const before = previous.current;
    const after: StepView = { promptMode, status };
    const next =
      before?.id === id && before.step === requested
        ? followStep(before.step, before.view, after)
        : step;
    previous.current = { id, step: next, view: after };
    if (next !== requested) {
      window.history.replaceState(
        null,
        '',
        batchHref(id, { promptId, stage, step: next })
      );
    }
  }, [id, promptId, promptMode, status, requested, stage, step]);

  return { step, view };
};
