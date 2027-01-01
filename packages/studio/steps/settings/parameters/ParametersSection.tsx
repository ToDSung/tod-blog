'use client';

import Field, {
  FieldDescription,
  FieldLabel,
} from '@tod-workspace/ui/components/Field';
import Select, {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@tod-workspace/ui/components/Select';
import Textarea from '@tod-workspace/ui/components/Textarea';
import { useId, useState } from 'react';

import type { Batch, BatchSettings, ModelSet } from '@/api/types';

import NumberField from '@/components/NumberField';
import SeedField from '@/components/SeedField';
import { NUMBER_SETTINGS } from '@/lib/numbers';
import { useSnapshot } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';

const DEFAULT_LABELS = {
  width: NUMBER_SETTINGS.width.label,
  height: NUMBER_SETTINGS.height.label,
  steps: NUMBER_SETTINGS.steps.label,
  cfg: NUMBER_SETTINGS.cfg.label,
  sampler: 'sampler',
  scheduler: 'scheduler',
} satisfies Record<keyof ModelSet['defaults'], string>;

const describeSwitch = (
  { defaults, name }: ModelSet,
  settings: BatchSettings
) => {
  const keys = Object.keys(DEFAULT_LABELS) as (keyof ModelSet['defaults'])[];
  const changes = keys
    .filter(key => settings[key] !== defaults[key])
    .map(
      key => `${DEFAULT_LABELS[key]} ${settings[key]} 改為 ${defaults[key]}`
    );
  return changes.length > 0
    ? `已套用「${name}」的預設值：${changes.join('、')}。`
    : `「${name}」的預設值和原本的參數相同，沒有改變。`;
};

export interface ParametersSectionProps {
  batch: Batch;
}

const ParametersSection = ({ batch }: ParametersSectionProps) => {
  const { modelSets, samplers, schedulers } = useSnapshot();
  const { change, editable, settings } = useBatchDraft(batch);
  const [switchNote, setSwitchNote] = useState('');
  const [switchCount, setSwitchCount] = useState(0);
  const fieldId = useId();

  const numberField = (key: keyof typeof NUMBER_SETTINGS) => {
    const { label, ...range } = NUMBER_SETTINGS[key];
    const isFilledBySwitch = key in DEFAULT_LABELS;
    return (
      <Field>
        <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
        <NumberField
          // A new field forgets its invalid text, even when its value stays the same.
          key={isFilledBySwitch ? switchCount : undefined}
          disabled={!editable}
          id={`${fieldId}-${key}`}
          label={label}
          value={settings[key]}
          onValueChange={value => change({ [key]: value })}
          {...range}
        />
      </Field>
    );
  };

  const changeModelSet = (modelSetId: string) => {
    const modelSet = modelSets.find(({ id }) => id === modelSetId);
    if (!modelSet) return;
    setSwitchCount(switchCount + 1);
    setSwitchNote(describeSwitch(modelSet, settings));
    change({ modelSetId, ...modelSet.defaults });
  };

  const selectField = (
    key: 'modelSetId' | 'sampler' | 'scheduler',
    label: string,
    options: { id: string; name: string }[],
    className?: string,
    onSelect = (value: string) => change({ [key]: value })
  ) => (
    <Field className={className}>
      <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
      <Select
        disabled={!editable}
        value={settings[key]}
        onValueChange={onSelect}
      >
        <SelectTrigger
          className='min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate'
          id={`${fieldId}-${key}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  /** Keeps the value of the batch when the config file no longer lists it. */
  const named = (names: string[], current: string) =>
    [...new Set([...names, current])].map(name => ({ id: name, name }));

  return (
    <section aria-label='生圖參數' className='flex flex-col gap-3'>
      <h2 className='text-base font-semibold'>生圖參數</h2>
      <div className='relative grid grid-cols-4 gap-x-3 gap-y-3.5'>
        {selectField(
          'modelSetId',
          '模型組合',
          modelSets,
          'col-span-2',
          changeModelSet
        )}
        {numberField('width')}
        {numberField('height')}
        <p
          className={
            switchNote
              ? 'col-span-4 text-[0.8rem] leading-relaxed text-pretty'
              : 'sr-only'
          }
          role='status'
        >
          {switchNote}
        </p>
        {numberField('steps')}
        {numberField('cfg')}
        {numberField('imagesPerPrompt')}
        {selectField(
          'sampler',
          'sampler',
          named(samplers, settings.sampler),
          'col-span-2'
        )}
        {selectField(
          'scheduler',
          'scheduler',
          named(schedulers, settings.scheduler),
          'col-span-2'
        )}
        <div className='col-span-4'>
          <SeedField
            disabled={!editable}
            label='取樣的 seed'
            randomLabel='每張圖隨機'
            seed={settings.samplingSeed}
            onChange={samplingSeed => change({ samplingSeed })}
          />
        </div>
        <div className='col-span-4'>
          <SeedField
            disabled={!editable}
            label='LoRA 抽選的 seed'
            randomLabel='每張圖隨機'
            seed={settings.loraSeed}
            onChange={loraSeed => change({ loraSeed })}
          />
        </div>
        <p className='col-span-4 max-w-[40ic] text-[0.8rem] leading-relaxed text-pretty text-muted-foreground'>
          固定時，每則提示詞的第一張使用取樣的 seed，之後每張加
          1；整批每張圖抽到的 LoRA 都相同。
        </p>
        <Field className='col-span-4'>
          <FieldLabel htmlFor={`${fieldId}-negative`}>負面提示詞</FieldLabel>
          <Textarea
            aria-describedby={
              settings.cfg === 1 ? `${fieldId}-negative-help` : undefined
            }
            className='min-h-9 py-1.5'
            disabled={!editable}
            id={`${fieldId}-negative`}
            value={settings.negativePrompt}
            onChange={event => change({ negativePrompt: event.target.value })}
          />
          {settings.cfg === 1 && (
            <FieldDescription id={`${fieldId}-negative-help`}>
              CFG 為 1 時，負面提示詞沒有作用。
            </FieldDescription>
          )}
        </Field>
      </div>
    </section>
  );
};

export default ParametersSection;
