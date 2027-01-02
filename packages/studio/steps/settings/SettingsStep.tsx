'use client';

import type { Batch } from '@/api/types';

import Pane from '@/components/Pane';
import { useImageSettings } from '@/state/useImageSettings';
import DefaultsAction from '@/steps/settings/DefaultsAction';
import ImageSettingsSections from '@/steps/settings/ImageSettingsSections';
import PromptsSection from '@/steps/settings/prompts/PromptsSection';

export interface SettingsStepProps {
  batch: Batch;
}

const SettingsStep = ({ batch }: SettingsStepProps) => {
  const source = useImageSettings(batch, null);

  return (
    <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4'>
      <PromptsSection batch={batch} />
      <Pane
        footer={<DefaultsAction batch={batch} />}
        label='LoRA 選單與生圖參數'
      >
        <ImageSettingsSections batch={batch} source={source} />
      </Pane>
    </div>
  );
};

export default SettingsStep;
