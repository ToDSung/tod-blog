'use client';

import type { Batch } from '@/api/types';

import LoraLibrary from '@/app/loras/LoraLibrary';
import { placeOfPrompt } from '@/lib/batch';
import { changeStage, stageSettings } from '@/lib/stages';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useImageSettings } from '@/state/useImageSettings';
import { useRequestedView } from '@/state/useSelectedBatch';
import { useSelectedPrompt } from '@/state/useSelectedPrompt';
import { useStage } from '@/state/useStage';

export interface BatchLoraLibraryProps {
  batch: Batch;
}

const BatchLoraLibrary = ({ batch }: BatchLoraLibraryProps) => {
  const { prompts } = useBatchDraft(batch);
  const { step } = useRequestedView(batch);
  const { selected } = useSelectedPrompt(batch, prompts);
  const prompt = step === 'confirm' ? selected : undefined;
  const { change, editable, settings } = useImageSettings(
    batch,
    prompt?.id ?? null
  );
  const { chooseStage, stage } = useStage(batch, settings);

  return (
    <LoraLibrary
      appliedIds={editable ? stageSettings(settings, stage).menuIds : null}
      batch={batch}
      group={
        prompt && {
          followsBase: prompt.settings === null,
          place: placeOfPrompt(prompts, prompt.id),
        }
      }
      stage={settings.secondStage.enabled ? stage : undefined}
      onAppliedChange={menuIds =>
        change(changeStage(settings, stage, { menuIds }))
      }
      onStageChange={chooseStage}
    />
  );
};

export default BatchLoraLibrary;
