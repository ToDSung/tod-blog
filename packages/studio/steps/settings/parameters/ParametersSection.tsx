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
import { useId } from 'react';

import type { Batch } from '@/api/types';

import NumberField from '@/components/NumberField';
import SeedField from '@/components/SeedField';
import { useSnapshot } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';

const NUMBER_FIELDS = {
  width: { label: '寬', min: 64, step: 64 },
  height: { label: '高', min: 64, step: 64 },
  steps: { label: 'steps', min: 1, step: 1 },
  cfg: { label: 'CFG', min: 0, step: 0.5 },
  imagesPerPrompt: { label: '每則張數', min: 1, step: 1 },
};

const SAMPLERS = ['euler', 'dpmpp_2m'];
const SCHEDULERS = ['simple', 'normal'];

export interface ParametersSectionProps {
  batch: Batch;
}

const ParametersSection = ({ batch }: ParametersSectionProps) => {
  const { modelSets } = useSnapshot();
  const { change, editable, settings } = useBatchDraft(batch);
  const fieldId = useId();

  const numberField = (key: keyof typeof NUMBER_FIELDS) => {
    const { label, ...range } = NUMBER_FIELDS[key];
    return (
      <Field>
        <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
        <NumberField
          disabled={!editable}
          id={`${fieldId}-${key}`}
          value={settings[key]}
          onValueChange={value => change({ [key]: value })}
          {...range}
        />
      </Field>
    );
  };

  const changeModelSet = (modelSetId: string) => {
    const modelSet = modelSets.find(({ id }) => id === modelSetId);
    change({ modelSetId, ...modelSet?.defaults });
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

  const named = (names: string[]) => names.map(name => ({ id: name, name }));

  return (
    <section aria-label='生圖參數' className='flex flex-col gap-3'>
      <h2 className='text-base font-semibold'>生圖參數</h2>
      <div className='grid grid-cols-4 gap-x-3 gap-y-3.5'>
        {selectField(
          'modelSetId',
          '模型組合',
          modelSets,
          'col-span-2',
          changeModelSet
        )}
        {numberField('width')}
        {numberField('height')}
        {numberField('steps')}
        {numberField('cfg')}
        {numberField('imagesPerPrompt')}
        {selectField('sampler', 'sampler', named(SAMPLERS), 'col-span-2')}
        {selectField('scheduler', 'scheduler', named(SCHEDULERS), 'col-span-2')}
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
