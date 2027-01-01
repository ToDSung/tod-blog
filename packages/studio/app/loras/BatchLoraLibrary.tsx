'use client';

import type { Batch } from '@/api/types';

import LoraLibrary from '@/app/loras/LoraLibrary';
import { changeStage, stageSettings } from '@/lib/stages';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useStage } from '@/state/useStage';

export interface BatchLoraLibraryProps {
  batch: Batch;
}

const BatchLoraLibrary = ({ batch }: BatchLoraLibraryProps) => {
  const { change, editable, settings } = useBatchDraft(batch);
  const { chooseStage, stage } = useStage(batch, settings);

  return (
    <LoraLibrary
      appliedIds={editable ? stageSettings(settings, stage).menuIds : null}
      batch={batch}
      stage={settings.secondStage.enabled ? stage : undefined}
      onAppliedChange={menuIds =>
        change(changeStage(settings, stage, { menuIds }))
      }
      onStageChange={chooseStage}
    />
  );
};

export default BatchLoraLibrary;
