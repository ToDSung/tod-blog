'use client';

import { useState } from 'react';

import type { Batch, ImageRecord, StageRecord } from '@/api/types';
import type { ReactNode } from 'react';

import Pane from '@/components/Pane';
import StatusBadge from '@/components/StatusBadge';
import ThumbnailGrid from '@/components/ThumbnailGrid';
import { completedImages, plannedImages } from '@/lib/batch';
import { STAGE_LABEL } from '@/lib/labels';
import { formatSize } from '@/lib/stages';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { describeRun } from '@/steps/generate/describeRun';
import RecordActions from '@/steps/result/RecordActions';

type Row = [label: string, value: ReactNode];

const loraRow = ({ loras }: StageRecord): Row => [
  '實際套用的 LoRA',
  loras.length === 0 ? (
    '沒有套用 LoRA'
  ) : (
    <ul className='flex flex-col gap-1'>
      {loras.map(({ drawn, lora, weight }, index) => (
        <li key={`${index}-${lora}`}>
          <span className='font-mono wrap-anywhere'>
            {lora} {weight}
          </span>
          {drawn && '（抽中）'}
        </li>
      ))}
    </ul>
  ),
];

const samplingRows = (stage: StageRecord): Row[] => [
  ['steps', stage.steps],
  ['CFG', stage.cfg],
  ['sampler', stage.sampler],
  ['scheduler', stage.scheduler],
];

/** Without a second stage, one group that needs no title. */
const recordGroups = (
  record: ImageRecord
): { rows: Row[]; title: string | null }[] => {
  const { secondStage } = record;
  const template: Row[] =
    record.template === record.prompt
      ? []
      : [['範本原文', record.template || '無']];
  const modelRow = (stage: StageRecord): Row => [
    '模型組合',
    stage.modelSetName,
  ];
  const size: Row = ['尺寸', formatSize(record)];
  const shared: Row[] = [
    ['負面提示詞', record.negativePrompt || '無'],
    ['取樣的 seed', record.samplingSeed],
    ['LoRA 抽選的 seed', record.loraSeed],
    ['動態提示詞的 seed', record.dynamicSeed ?? '沒有使用'],
  ];
  if (!secondStage) {
    return [
      {
        title: null,
        rows: [
          loraRow(record),
          ...template,
          modelRow(record),
          size,
          ...samplingRows(record),
          ...shared,
        ],
      },
    ];
  }
  return [
    {
      title: STAGE_LABEL.first,
      rows: [loraRow(record), modelRow(record), size, ...samplingRows(record)],
    },
    {
      title: STAGE_LABEL.second,
      rows: [
        loraRow(secondStage),
        modelRow(secondStage),
        ['放大倍率', `${secondStage.upscale} 倍`],
        ['最後的尺寸', formatSize(record, secondStage.upscale)],
        ...samplingRows(secondStage),
        ['denoise', secondStage.denoise],
      ],
    },
    { title: '兩段共用', rows: [...template, ...shared] },
  ];
};

export interface ResultStepProps {
  batch: Batch;
}

const ResultStep = ({ batch }: ResultStepProps) => {
  const { client } = useStudio();
  const snapshot = useSnapshot();
  const { images, name, status } = batch;
  const [selectedId, setSelectedId] = useState(images[0].id);
  const selected = images.find(({ id }) => id === selectedId) ?? images[0];
  const { record } = selected;
  const aspectRatio = record.width / record.height;
  const place = images.indexOf(selected) + 1;
  const completed = completedImages(batch);
  const total = plannedImages(batch);
  const incomplete = images.length - completed;

  const detail =
    status.kind === 'cancelled'
      ? `其餘 ${total - completed} 張不會再畫。`
      : describeRun(batch, snapshot);

  return (
    <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_25rem] gap-4'>
      <Pane label='縮圖'>
        <div className='flex flex-col gap-2'>
          <div className='flex items-center gap-2.5'>
            <h2 className='truncate text-base font-semibold'>{name}</h2>
            <StatusBadge status={status} />
          </div>
          <p className='text-sm text-muted-foreground tabular-nums'>
            已完成 {completed} 張，共 {total} 張。{detail}
            {incomplete > 0 && `有 ${incomplete} 張只有紀錄，沒有圖片。`}
          </p>
        </div>
        <ThumbnailGrid
          aspectRatio={aspectRatio}
          label='批次的圖片'
          selectedId={selected.id}
          thumbnails={images.map(({ id, state }, index) =>
            state === 'complete'
              ? {
                  kind: 'image',
                  id,
                  label: `第 ${index + 1} 張`,
                  background: client.imageBackground(id),
                }
              : { kind: 'incomplete', id, label: `第 ${index + 1} 張，未完成` }
          )}
          onSelect={setSelectedId}
        />
      </Pane>
      <Pane
        footer={
          <RecordActions batchName={name} imageId={selected.id} place={place} />
        }
        label='圖片與紀錄'
      >
        {selected.state === 'complete' ? (
          <div
            aria-label={`第 ${place} 張圖片`}
            className='shrink-0 self-center rounded-lg bg-contain bg-center bg-no-repeat'
            role='img'
            style={{
              aspectRatio,
              width: `min(100%, min(20rem, 40dvh) * ${aspectRatio})`,
              backgroundImage: client.imageBackground(selected.id),
            }}
          />
        ) : (
          <p className='text-sm leading-relaxed text-pretty text-warning'>
            這張圖未完成，只有紀錄，沒有圖片。
          </p>
        )}
        <div className='flex flex-col gap-1.5'>
          <h3 className='text-sm font-semibold'>第 {place} 張的紀錄</h3>
          <p className='text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap'>
            {record.prompt}
          </p>
        </div>
        {recordGroups(record).map(({ rows, title }) => (
          <div
            key={title}
            aria-label={title ?? undefined}
            className='flex flex-col gap-1.5'
            role={title ? 'group' : undefined}
          >
            {title && <h4 className='text-sm font-semibold'>{title}</h4>}
            <dl className='grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.8rem] leading-relaxed'>
              {rows.map(([label, value]) => (
                <div key={label} className='col-span-2 grid grid-cols-subgrid'>
                  <dt className='text-muted-foreground'>{label}</dt>
                  <dd className='wrap-anywhere whitespace-pre-wrap tabular-nums'>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </Pane>
    </div>
  );
};

export default ResultStep;
