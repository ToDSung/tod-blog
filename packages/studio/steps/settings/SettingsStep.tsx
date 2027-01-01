import type { Batch } from '@/api/types';

import Pane from '@/components/Pane';
import MenusSection from '@/steps/settings/menus/MenusSection';
import ParametersSection from '@/steps/settings/parameters/ParametersSection';
import PromptsSection from '@/steps/settings/prompts/PromptsSection';

export interface SettingsStepProps {
  batch: Batch;
}

const SettingsStep = ({ batch }: SettingsStepProps) => {
  return (
    <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4'>
      <PromptsSection batch={batch} />
      <Pane label='LoRA 選單與生圖參數'>
        <MenusSection batch={batch} />
        <ParametersSection batch={batch} />
      </Pane>
    </div>
  );
};

export default SettingsStep;
