import type { BatchSettings, BatchStatus } from '@/api/types';

import { editScope, hasEnded, statusWork } from '@/lib/batch';

export const STEPS = ['settings', 'confirm', 'images'] as const;

export type Step = (typeof STEPS)[number];

export interface StepView {
  promptMode: BatchSettings['promptMode'];
  status: BatchStatus;
}

export const canOpenStep = (step: Step, view: StepView): boolean => {
  const { promptMode, status } = view;
  switch (step) {
    case 'settings':
      return true;
    case 'confirm':
      return promptMode === 'generate' && status.kind !== 'draft';
    case 'images':
      return statusWork(status) === 'images' || hasEnded(status);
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
    case 'done':
    case 'cancelled':
      return 'images';
    case 'queued':
    case 'paused':
    case 'interrupted':
      return status.work === 'prompts' ? 'confirm' : 'images';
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
  const scopeBefore = editScope(before.status, before);
  const scopeAfter = editScope(after.status, after);
  const lostItsFields =
    (step === 'settings' &&
      scopeBefore === 'everything' &&
      scopeAfter !== 'everything') ||
    (step === 'confirm' &&
      scopeBefore !== 'nothing' &&
      scopeAfter === 'nothing');
  return (!sameStatus && wasWatching) || lostItsFields
    ? homeStep(after)
    : resolveStep(step, after);
};
