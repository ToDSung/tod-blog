'use client';

import Stepper, { StepperItem } from '@tod-workspace/ui/composed/Stepper';
import { useEffect, useRef } from 'react';

import type { Batch } from '@/api/types';
import type { Step } from '@/state/steps';
import type { ReactNode } from 'react';

import SaveStatus from '@/components/SaveStatus';
import { STEPS, canOpenStep } from '@/state/steps';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useFittingSecondStage } from '@/state/useFittingSecondStage';
import { batchHref, useRequestedStage } from '@/state/useSelectedBatch';
import { useStep } from '@/state/useStep';
import ConfirmStep from '@/steps/confirm/ConfirmStep';
import GenerateStep from '@/steps/generate/GenerateStep';
import ResultStep from '@/steps/result/ResultStep';
import SettingsStep from '@/steps/settings/SettingsStep';

const STEP_LABEL: Record<Step, string> = {
  settings: '設定',
  confirm: '確認提示詞',
  generate: '生圖',
  result: '結果',
};

export interface BatchScreenProps {
  batch: Batch;
}

const BatchScreen = ({ batch }: BatchScreenProps) => {
  const draft = useBatchDraft(batch);
  const { step, view } = useStep(batch, draft.settings.promptMode);
  const stage = useRequestedStage(batch);
  useFittingSecondStage(batch, draft);

  const stepperRef = useRef<HTMLDivElement>(null);
  const shown = useRef({ batchId: batch.id, step });

  // A step that places the focus itself has done so by now.
  useEffect(() => {
    const { batchId, step: before } = shown.current;
    if (batchId === batch.id && before === step) return;
    shown.current = { batchId: batch.id, step };
    if (document.activeElement !== document.body) return;
    stepperRef.current
      ?.querySelector<HTMLElement>('[aria-current="step"]')
      ?.focus();
  }, [batch.id, step]);

  const openStep = (next: Step) => {
    window.history.pushState(null, '', batchHref(batch.id, next, stage));
  };

  const content: Record<Step, () => ReactNode> = {
    settings: () => <SettingsStep key={batch.id} batch={batch} />,
    confirm: () => (
      <ConfirmStep
        key={batch.id}
        batch={batch}
        onBackToSettings={() => openStep('settings')}
      />
    ),
    generate: () => <GenerateStep key={batch.id} batch={batch} />,
    result: () => <ResultStep key={batch.id} batch={batch} />,
  };

  return (
    <main className='flex min-h-0 min-w-0 flex-1 flex-col gap-2.5'>
      <div
        ref={stepperRef}
        className='flex shrink-0 items-center justify-between gap-4 pt-1'
      >
        <Stepper aria-label='批次的步驟' className='w-auto shrink-0'>
          {STEPS.map(item => (
            <StepperItem
              key={item}
              current={item === step}
              disabled={!canOpenStep(item, view)}
              onClick={() => openStep(item)}
            >
              {STEP_LABEL[item]}
            </StepperItem>
          ))}
        </Stepper>
        <SaveStatus batch={batch} />
      </div>
      {content[step]()}
    </main>
  );
};

export default BatchScreen;
