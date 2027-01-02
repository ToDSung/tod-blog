'use client';

import Button from '@tod-workspace/ui/components/Button';
import RadioGroup, {
  RadioGroupItem,
} from '@tod-workspace/ui/components/RadioGroup';
import { useId, useState } from 'react';

import type { Batch, Prompt } from '@/api/types';

import ConfirmDialog from '@/components/ConfirmDialog';
import Pane from '@/components/Pane';
import { placeOfPrompt } from '@/lib/batch';
import { drawSame, imageSettingsOf } from '@/lib/imageSettings';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useImageSettings } from '@/state/useImageSettings';
import ImageSettingsSections from '@/steps/settings/ImageSettingsSections';

export interface GroupSettingsProps {
  batch: Batch;
  /** As it is on screen, which may be newer than the saved one. */
  prompt: Prompt;
}

const GroupSettings = ({ batch, prompt }: GroupSettingsProps) => {
  const {
    changePrompts,
    prompts,
    promptsEditable,
    scope,
    settings: base,
    submit,
  } = useBatchDraft(batch);
  const source = useImageSettings(batch, prompt.id);
  const [asking, setAsking] = useState(false);
  const [applying, setApplying] = useState(false);
  const fieldId = useId();
  const { id, settings: own, text } = prompt;
  const place = placeOfPrompt(prompts, id);
  const others = prompts.length - 1;

  // Otherwise the question would come back once the batch is unlocked.
  if (!promptsEditable && (asking || applying)) {
    setAsking(false);
    setApplying(false);
  }

  const setOwn = (settings: Prompt['settings']) =>
    changePrompts(
      prompts.map(other => (other.id === id ? { ...other, settings } : other))
    );

  const followBase = () => {
    if (!promptsEditable || !own) return;
    if (drawSame(own, base)) setOwn(null);
    else setAsking(true);
  };

  const applyToOthers = () => {
    const settings = imageSettingsOf(source.settings);
    changePrompts(
      prompts.map(other => (other.id === id ? other : { ...other, settings }))
    );
  };

  const choices = [
    { value: 'base', label: '跟隨基座' },
    { value: 'own', label: '這一組獨立設定' },
  ];

  const hint = () => {
    if (own) return null;
    if (scope === 'nothing') return '目前顯示基座的內容。';
    const way = scope === 'everything' ? '，或回到基座修改全部跟隨的組' : '';
    return `目前顯示基座的內容。要修改時，選擇「這一組獨立設定」${way}。`;
  };

  const footer = scope !== 'nothing' && (
    <>
      <Button
        aria-disabled={!promptsEditable}
        className='aria-disabled:opacity-50'
        disabled={others === 0}
        variant='outline'
        onClick={() => promptsEditable && setApplying(true)}
      >
        套用到其他組
      </Button>
      <Button
        aria-disabled={!promptsEditable || !own}
        className='aria-disabled:opacity-50'
        variant='outline'
        onClick={followBase}
      >
        還原
      </Button>
      <Button
        aria-disabled={!promptsEditable}
        className='ml-auto aria-disabled:opacity-50'
        disabled={text.trim() === ''}
        variant='secondary'
        onClick={() => void submit({ work: 'images', promptIds: [id] })}
      >
        只畫這一組
      </Button>
    </>
  );

  return (
    <Pane footer={footer} label='這一組的設定'>
      <div className='flex flex-col gap-3'>
        <h2 className='text-base font-semibold tabular-nums'>
          第 {place} 組的設定
        </h2>
        <RadioGroup
          aria-label={`第 ${place} 組使用的設定`}
          className='flex flex-wrap gap-x-6 gap-y-2'
          disabled={!promptsEditable}
          value={own ? 'own' : 'base'}
          onValueChange={value => {
            if (value === 'own') setOwn(imageSettingsOf(base));
            else followBase();
          }}
        >
          {choices.map(({ label, value }) => (
            <div key={value} className='flex items-center gap-2'>
              <RadioGroupItem id={`${fieldId}-${value}`} value={value} />
              <label
                className='text-sm font-medium'
                htmlFor={`${fieldId}-${value}`}
              >
                {label}
              </label>
            </div>
          ))}
        </RadioGroup>
        {hint() && (
          <p className='max-w-[40ic] text-[0.8rem] leading-relaxed text-pretty text-muted-foreground'>
            {hint()}
          </p>
        )}
      </div>
      <ImageSettingsSections batch={batch} source={source} />

      <ConfirmDialog
        confirmLabel='跟隨基座'
        description='這一組的獨立設定會被捨棄，不能復原。'
        open={asking}
        title={`第 ${place} 組改為跟隨基座？`}
        variant='destructive'
        onConfirm={() => setOwn(null)}
        onOpenChange={setAsking}
      />
      <ConfirmDialog
        confirmLabel='套用'
        description={`會取代其他 ${others} 組的設定，這些組都會改為獨立設定，不能復原。`}
        open={applying}
        title={`把第 ${place} 組的設定套用到其他組？`}
        onConfirm={applyToOthers}
        onOpenChange={setApplying}
      />
    </Pane>
  );
};

export default GroupSettings;
