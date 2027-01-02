import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';

import type { Stage } from '@/api/types';

import { STAGE_LABEL } from '@/lib/labels';

export interface StageToggleProps {
  stage: Stage;
  onStageChange: (stage: Stage) => void;
}

const StageToggle = ({ stage, onStageChange }: StageToggleProps) => {
  return (
    <ToggleGroup
      aria-label='要查看的採樣段'
      type='single'
      value={stage}
      onValueChange={value => {
        if (value === 'first' || value === 'second') onStageChange(value);
      }}
    >
      <ToggleGroupItem value='first'>{STAGE_LABEL.first}</ToggleGroupItem>
      <ToggleGroupItem value='second'>{STAGE_LABEL.second}</ToggleGroupItem>
    </ToggleGroup>
  );
};

export default StageToggle;
