'use client';

import { useState } from 'react';

import type { Batch } from '@/api/types';

import Pane from '@/components/Pane';
import StatusBadge from '@/components/StatusBadge';
import ThumbnailGrid from '@/components/ThumbnailGrid';
import { completedImages, plannedImages } from '@/lib/batch';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { describeRun } from '@/steps/generate/describeRun';
import RecordActions from '@/steps/result/RecordActions';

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

  const details = [
    ...(record.template === record.prompt
      ? []
      : [['範本原文', record.template]]),
    ['模型組合', record.modelSetName],
    ['尺寸', `${record.width} × ${record.height}`],
    ['steps', record.steps],
    ['CFG', record.cfg],
    ['sampler', record.sampler],
    ['scheduler', record.scheduler],
    ['負面提示詞', record.negativePrompt || '無'],
    ['取樣的 seed', record.samplingSeed],
    ['LoRA 抽選的 seed', record.loraSeed],
    ['動態提示詞的 seed', record.dynamicSeed ?? '沒有使用'],
  ];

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
        <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.8rem] leading-relaxed'>
          <dt className='text-muted-foreground'>實際套用的 LoRA</dt>
          <dd>
            {record.loras.length === 0 ? (
              '沒有套用 LoRA'
            ) : (
              <ul className='flex flex-col gap-1'>
                {record.loras.map(({ drawn, lora, weight }, index) => (
                  <li key={`${index}-${lora}`}>
                    <span className='font-mono wrap-anywhere'>
                      {lora} {weight}
                    </span>
                    {drawn && '（抽中）'}
                  </li>
                ))}
              </ul>
            )}
          </dd>
          {details.map(([label, value]) => (
            <div key={label} className='col-span-2 grid grid-cols-subgrid'>
              <dt className='text-muted-foreground'>{label}</dt>
              <dd className='wrap-anywhere whitespace-pre-wrap tabular-nums'>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </Pane>
    </div>
  );
};

export default ResultStep;
