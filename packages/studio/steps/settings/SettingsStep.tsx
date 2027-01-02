'use client';

import { useState } from 'react';

import type { Batch } from '@/api/types';
import type { SetsNote } from '@/lib/modelSets';

import Pane from '@/components/Pane';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useStage } from '@/state/useStage';
import DefaultsAction from '@/steps/settings/DefaultsAction';
import MenusSection from '@/steps/settings/menus/MenusSection';
import ParametersSection from '@/steps/settings/parameters/ParametersSection';
import PromptsSection from '@/steps/settings/prompts/PromptsSection';
import StagesSection from '@/steps/settings/stages/StagesSection';

export interface SettingsStepProps {
  batch: Batch;
}

const SettingsStep = ({ batch }: SettingsStepProps) => {
  const { settings } = useBatchDraft(batch);
  const { chooseStage, stage } = useStage(batch, settings);
  const [note, setNote] = useState<SetsNote>({ place: 'switch', text: '' });
  const noteAt = (place: SetsNote['place']) =>
    note.place === place ? note.text : '';

  return (
    <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4'>
      <PromptsSection batch={batch} />
      <Pane
        footer={<DefaultsAction batch={batch} />}
        label='LoRA 選單與生圖參數'
      >
        <StagesSection
          batch={batch}
          note={noteAt('switch')}
          stage={stage}
          onNoteChange={text => setNote({ place: 'switch', text })}
          onStageChange={chooseStage}
        />
        <MenusSection batch={batch} stage={stage} />
        <ParametersSection
          batch={batch}
          note={noteAt(stage)}
          stage={stage}
          onNoteChange={text => setNote({ place: stage, text })}
        />
      </Pane>
    </div>
  );
};

export default SettingsStep;
