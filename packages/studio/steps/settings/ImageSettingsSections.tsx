'use client';

import { useState } from 'react';

import type { Batch } from '@/api/types';
import type { SetsNote } from '@/lib/modelSets';
import type { ImageSettingsSource } from '@/state/useImageSettings';

import { useStage } from '@/state/useStage';
import MenusSection from '@/steps/settings/menus/MenusSection';
import ParametersSection from '@/steps/settings/parameters/ParametersSection';
import StagesSection from '@/steps/settings/stages/StagesSection';

export interface ImageSettingsSectionsProps {
  batch: Batch;
  source: ImageSettingsSource;
}

/** The settings that the base and a prompt with its own have in common. */
const ImageSettingsSections = ({
  batch,
  source,
}: ImageSettingsSectionsProps) => {
  const { chooseStage, stage } = useStage(batch, source.settings);
  const [note, setNote] = useState<SetsNote>({ place: 'switch', text: '' });
  const noteAt = (place: SetsNote['place']) =>
    note.place === place ? note.text : '';

  return (
    <>
      <StagesSection
        note={noteAt('switch')}
        source={source}
        stage={stage}
        onNoteChange={text => setNote({ place: 'switch', text })}
        onStageChange={chooseStage}
      />
      <MenusSection batch={batch} source={source} stage={stage} />
      <ParametersSection
        note={noteAt(stage)}
        source={source}
        stage={stage}
        onNoteChange={text => setNote({ place: stage, text })}
      />
    </>
  );
};

export default ImageSettingsSections;
