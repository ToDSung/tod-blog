import type { BatchSettings, BatchStatus } from '@/api/types';

import { acceptsEdits, statusWork } from '@/lib/batch';

export const STEPS = ['settings', 'confirm', 'generate', 'result'] as const;

export type Step = (typeof STEPS)[number];

export interface StepView {
  hasImages: boolean;
  promptMode: BatchSettings['promptMode'];
  status: BatchStatus;
}

export const canOpenStep = (step: Step, view: StepView): boolean => {
  const { hasImages, promptMode, status } = view;
  switch (step) {
    case 'settings':
      return true;
    case 'confirm':
      return promptMode === 'generate' && status.kind !== 'draft';
    case 'generate':
      return (
        statusWork(status) === 'images' ||
        status.kind === 'done' ||
        status.kind === 'cancelled'
      );
    case 'result':
      return hasImages;
  }
};

const stepOfStatus = (status: BatchStatus): Step => {
  switch (status.kind) {
    case 'draft':
      return 'settings';
    case 'prompting':
    case 'review':
      return 'confirm';
    case 'generating':
      return 'generate';
    case 'queued':
    case 'paused':
    case 'interrupted':
      return status.work === 'prompts' ? 'confirm' : 'generate';
    case 'done':
    case 'cancelled':
      return 'result';
  }
};

/** Falls back to the settings, the only step that every batch can open. */
export const homeStep = (view: StepView): Step => {
  const step = stepOfStatus(view.status);
  return canOpenStep(step, view) ? step : 'settings';
};

export const resolveStep = (
  requested: Step | undefined,
  view: StepView
): Step => {
  return requested && canOpenStep(requested, view) ? requested : homeStep(view);
};

export const followStep = (
  step: Step,
  before: StepView,
  after: StepView
): Step => {
  const sameStatus =
    before.status.kind === after.status.kind &&
    statusWork(before.status) === statusWork(after.status);
  const wasWatching = step === homeStep(before);
  const lostItsFields =
    step === 'settings' &&
    acceptsEdits(before.status) &&
    !acceptsEdits(after.status);
  return (!sameStatus && wasWatching) || lostItsFields
    ? homeStep(after)
    : resolveStep(step, after);
};
