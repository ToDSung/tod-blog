'use client';

import Switch from '@tod-workspace/ui/components/Switch';
import { useId } from 'react';

import type { Batch, Stage } from '@/api/types';

import StageToggle from '@/components/StageToggle';
import { acceptsEdits } from '@/lib/batch';
import {
  fittingSets,
  otherFittingSet,
  turnOnSecondStage,
} from '@/lib/modelSets';
import { useSnapshot } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';

export interface StagesSectionProps {
  batch: Batch;
  note: string;
  stage: Stage;
  onNoteChange: (note: string) => void;
  onStageChange: (stage: Stage) => void;
}

const StagesSection = ({
  batch,
  note,
  stage,
  onNoteChange,
  onStageChange,
}: StagesSectionProps) => {
  const { modelSets } = useSnapshot();
  const { change, editable, settings } = useBatchDraft(batch);
  const switchId = useId();
  const helpId = `${switchId}-help`;
  const { modelSetId, secondStage } = settings;
  const { enabled } = secondStage;
  const firstSet = modelSets.find(({ id }) => id === modelSetId);
  const canTurnOn = fittingSets(modelSets, modelSetId).length > 0;

  const toggle = (checked: boolean) => {
    const turnedOn = checked ? turnOnSecondStage(settings, modelSets) : null;
    onNoteChange(turnedOn?.note ?? '');
    change({
      secondStage: turnedOn?.secondStage ?? { ...secondStage, enabled: false },
    });
  };

  const help = () => {
    if (enabled) {
      return `第一段畫出構圖，${secondStage.upscale === 1 ? '' : '放大後'}由第二段重繪，只保存第二段的圖片。`;
    }
    if (!acceptsEdits(batch.status)) return null;
    if (!canTurnOn) {
      return '設定檔已經沒有第一段的模型組合，換成其他組合後才能開啟。';
    }
    return otherFittingSet(modelSets, modelSetId)
      ? null
      : `沒有其他模型組合可以和「${firstSet?.name}」搭配，所以預設關閉。開啟後，兩段使用同一個組合。`;
  };
  const helpText = help();

  return (
    <section aria-label='雙採樣' className='flex flex-col gap-2'>
      <div className='flex min-h-8 items-center gap-2'>
        <Switch
          aria-describedby={helpText ? helpId : undefined}
          checked={enabled}
          disabled={!editable || (!enabled && !canTurnOn)}
          id={switchId}
          onCheckedChange={toggle}
        />
        <label className='text-sm font-medium' htmlFor={switchId}>
          雙採樣
        </label>
        {enabled && (
          <div className='ml-auto'>
            <StageToggle stage={stage} onStageChange={onStageChange} />
          </div>
        )}
      </div>
      {helpText && (
        <p
          className='max-w-[40ic] text-[0.8rem] leading-relaxed text-pretty text-muted-foreground'
          id={helpId}
        >
          {helpText}
        </p>
      )}
      <p
        className={
          note
            ? 'max-w-[40ic] text-[0.8rem] leading-relaxed text-pretty'
            : 'sr-only'
        }
        role='status'
      >
        {note}
      </p>
    </section>
  );
};

export default StagesSection;
