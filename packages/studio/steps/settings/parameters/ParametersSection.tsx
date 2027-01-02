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

import type { ImageSettings, Stage } from '@/api/types';
import type { ImageSettingsSource } from '@/state/useImageSettings';

import NumberField from '@/components/NumberField';
import SeedField from '@/components/SeedField';
import { STAGE_LABEL } from '@/lib/labels';
import {
  describeSwitch,
  fittingSets,
  followFirstStage,
  stageDefaults,
} from '@/lib/modelSets';
import { NUMBER_SETTINGS } from '@/lib/numbers';
import {
  UPSCALES,
  changeStage,
  describeOversize,
  formatSize,
  stageSettings,
  stagesInUse,
} from '@/lib/stages';
import { useSnapshot } from '@/state/StudioProvider';

const describeNegativePrompt = (settings: ImageSettings) => {
  const stages = stagesInUse(settings);
  const effective = stages.filter(
    stage => stageSettings(settings, stage).cfg !== 1
  );
  if (effective.length === stages.length) return null;
  if (stages.length === 1) return 'CFG 為 1 時，負面提示詞沒有作用。';
  if (effective.length === 0) {
    return '兩段的 CFG 都是 1，負面提示詞沒有作用。';
  }
  const [other] = stages.filter(stage => !effective.includes(stage));
  return `${STAGE_LABEL[other]}的 CFG 是 1，負面提示詞只在${STAGE_LABEL[effective[0]]}有作用。`;
};

export interface ParametersSectionProps {
  note: string;
  source: ImageSettingsSource;
  stage: Stage;
  onNoteChange: (note: string) => void;
}

const ParametersSection = ({
  note,
  source,
  stage,
  onNoteChange,
}: ParametersSectionProps) => {
  const { modelSets, samplers, schedulers } = useSnapshot();
  const { change, editable, settings } = source;
  const [switchCounts, setSwitchCounts] = useState({ first: 0, second: 0 });
  const fieldId = useId();
  const { secondStage } = settings;
  const withSecond = secondStage.enabled;
  const values = stageSettings(settings, stage);
  const negativeNote = describeNegativePrompt(settings);
  const oversize = editable ? describeOversize(settings) : null;

  const numberField = (
    key: keyof typeof NUMBER_SETTINGS,
    value: number,
    // A new field forgets its invalid text, even when its value stays the same.
    fieldKey: string,
    onValueChange: (value: number) => void
  ) => {
    const { label, ...range } = NUMBER_SETTINGS[key];
    return (
      <Field>
        <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
        <NumberField
          key={fieldKey}
          disabled={!editable}
          id={`${fieldId}-${key}`}
          label={label}
          value={value}
          onValueChange={onValueChange}
          {...range}
        />
      </Field>
    );
  };

  const sharedNumberField = (
    key: 'height' | 'imagesPerPrompt' | 'width',
    fieldKey: string
  ) =>
    numberField(key, settings[key], fieldKey, value =>
      change({ [key]: value })
    );

  const stageNumberField = (key: 'cfg' | 'steps') =>
    numberField(key, values[key], `${stage}-${switchCounts[stage]}`, value =>
      change(changeStage(settings, stage, { [key]: value }))
    );

  const changeModelSet = (modelSetId: string) => {
    const modelSet = modelSets.find(({ id }) => id === modelSetId);
    if (!modelSet) return;
    const changes =
      stage === 'first'
        ? { modelSetId, ...modelSet.defaults }
        : stageDefaults(modelSet);
    const followed =
      stage === 'first'
        ? followFirstStage({ modelSetId, secondStage }, modelSets)
        : null;
    setSwitchCounts({ ...switchCounts, [stage]: switchCounts[stage] + 1 });
    onNoteChange(`${describeSwitch(modelSet, values)}${followed?.note ?? ''}`);
    change({
      ...changeStage(settings, stage, changes),
      ...(followed && { secondStage: followed.secondStage }),
    });
  };

  const selectField = (
    key: 'modelSetId' | 'sampler' | 'scheduler' | 'upscale',
    label: string,
    value: string,
    options: { id: string; name: string }[],
    onSelect: (value: string) => void
  ) => (
    <Field className='col-span-2'>
      <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
      <Select disabled={!editable} value={value} onValueChange={onSelect}>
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
  const namedField = (key: 'sampler' | 'scheduler', names: string[]) =>
    selectField(
      key,
      key,
      values[key],
      [...new Set([...names, values[key]])].map(name => ({ id: name, name })),
      value => change(changeStage(settings, stage, { [key]: value }))
    );

  const offeredSets =
    stage === 'first' ? modelSets : fittingSets(modelSets, settings.modelSetId);
  // A locked batch can hold a set that is gone or no longer fits.
  const modelSetOptions = offeredSets.some(({ id }) => id === values.modelSetId)
    ? offeredSets
    : [
        ...offeredSets,
        modelSets.find(({ id }) => id === values.modelSetId) ?? {
          id: values.modelSetId,
          name: values.modelSetId,
        },
      ];

  const size = (
    <>
      {sharedNumberField('width', `size-${switchCounts.first}`)}
      {sharedNumberField('height', `size-${switchCounts.first}`)}
    </>
  );
  const stageNumbers = (
    <>
      {stageNumberField('steps')}
      {stageNumberField('cfg')}
    </>
  );
  const imagesPerPrompt = sharedNumberField('imagesPerPrompt', 'images');

  const seedsAndNegativePrompt = (
    <>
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
            negativeNote ? `${fieldId}-negative-help` : undefined
          }
          className='min-h-9 py-1.5'
          disabled={!editable}
          id={`${fieldId}-negative`}
          value={settings.negativePrompt}
          onChange={event => change({ negativePrompt: event.target.value })}
        />
        {negativeNote && (
          <FieldDescription id={`${fieldId}-negative-help`}>
            {negativeNote}
          </FieldDescription>
        )}
      </Field>
    </>
  );

  const title = withSecond ? `${STAGE_LABEL[stage]}的生圖參數` : '生圖參數';

  return (
    <>
      <section aria-label={title} className='flex flex-col gap-3'>
        <h2 className='text-base font-semibold'>{title}</h2>
        <div className='relative grid grid-cols-4 gap-x-3 gap-y-3.5'>
          {selectField(
            'modelSetId',
            '模型組合',
            values.modelSetId,
            modelSetOptions,
            changeModelSet
          )}
          {withSecond ? stageNumbers : size}
          <p
            className={
              note
                ? 'col-span-4 text-[0.8rem] leading-relaxed text-pretty'
                : 'sr-only'
            }
            role='status'
          >
            {note}
          </p>
          {!withSecond && (
            <>
              {stageNumbers}
              {imagesPerPrompt}
            </>
          )}
          {namedField('sampler', samplers)}
          {namedField('scheduler', schedulers)}
          {stage === 'second' && (
            <>
              {selectField(
                'upscale',
                '放大倍率',
                String(secondStage.upscale),
                UPSCALES.map(upscale => ({
                  id: String(upscale),
                  name: `${upscale} 倍`,
                })),
                value => {
                  const upscale = UPSCALES.find(item => String(item) === value);
                  if (upscale) {
                    change({ secondStage: { ...secondStage, upscale } });
                  }
                }
              )}
              {numberField('denoise', secondStage.denoise, 'denoise', denoise =>
                change({ secondStage: { ...secondStage, denoise } })
              )}
            </>
          )}
          {!withSecond && seedsAndNegativePrompt}
        </div>
      </section>
      {withSecond && (
        <section aria-label='兩段共用的參數' className='flex flex-col gap-3'>
          <h2 className='text-base font-semibold'>兩段共用的參數</h2>
          <div className='relative grid grid-cols-4 gap-x-3 gap-y-3.5'>
            {size}
            {imagesPerPrompt}
            <dl className='flex flex-col gap-2 whitespace-nowrap'>
              <dt className='text-[0.8rem] leading-snug font-medium'>
                最後的尺寸
              </dt>
              <dd className='flex h-8 items-center text-sm tabular-nums'>
                {formatSize(settings, secondStage.upscale)}
              </dd>
            </dl>
            <p
              aria-live='polite'
              className={
                oversize
                  ? 'col-span-4 text-xs leading-4 font-normal text-pretty text-destructive'
                  : 'sr-only'
              }
            >
              {oversize}
            </p>
            {seedsAndNegativePrompt}
          </div>
        </section>
      )}
    </>
  );
};

export default ParametersSection;
