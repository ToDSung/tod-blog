'use client';

import Progress from '@tod-workspace/ui/components/Progress';
import { useEffect, useRef } from 'react';

import type { Batch } from '@/api/types';
import type { Thumbnail } from '@/components/ThumbnailGrid';

import Pane from '@/components/Pane';
import RunActions from '@/components/RunActions';
import StatusBadge from '@/components/StatusBadge';
import ThumbnailGrid from '@/components/ThumbnailGrid';
import {
  completedImages,
  plannedImages,
  progressPercent,
  statusWork,
} from '@/lib/batch';
import { STAGE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { stageSettings } from '@/lib/stages';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { describeCancel } from '@/steps/generate/describeCancel';
import { describeRun } from '@/steps/generate/describeRun';

export interface GenerateStepProps {
  batch: Batch;
}

const GenerateStep = ({ batch }: GenerateStepProps) => {
  const { client } = useStudio();
  const snapshot = useSnapshot();
  const { images, name, settings, status } = batch;
  const total = plannedImages(batch);
  const completed = completedImages(batch);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The button that led here, or that changed the status, is often gone.
  useEffect(() => {
    if (document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [status.kind]);

  const detail = describeRun(batch, snapshot);
  const sampling = status.kind === 'generating' && {
    stage: settings.secondStage.enabled ? STAGE_LABEL[status.stage] : '',
    step: status.samplingStep,
    steps: stageSettings(settings, status.stage).steps,
  };

  const thumbnails = Array.from({ length: total }, (_, index): Thumbnail => {
    const image = images.at(index);
    const label = `第 ${index + 1} 張`;
    if (image?.state === 'complete') {
      return {
        kind: 'image',
        id: image.id,
        label,
        background: client.imageBackground(image.id),
      };
    }
    if (image) {
      return { kind: 'incomplete', id: image.id, label: `${label}，未完成` };
    }
    const placeholder = `pending-${index}`;
    if (index === images.length && status.kind === 'generating') {
      return { kind: 'current', id: placeholder, label: '生圖中' };
    }
    if (index === images.length && status.kind === 'paused') {
      return { kind: 'current', id: placeholder, label: '暫停' };
    }
    return { kind: 'pending', id: placeholder, label: String(index + 1) };
  });

  return (
    <Pane className='flex-1' label='生圖'>
      <div className='flex flex-col gap-2.5'>
        <div className='flex min-h-8 items-center gap-2.5'>
          <h2
            ref={headingRef}
            className='truncate text-base font-semibold outline-none'
            tabIndex={-1}
          >
            {name}
          </h2>
          <StatusBadge status={status} />
          <div className='ml-auto min-w-0'>
            <RunActions batch={batch} />
          </div>
        </div>
        <p className='text-sm tabular-nums'>
          已完成 {completed} 張，共 {total} 張。{detail}
        </p>
        <p aria-live='polite' className='sr-only'>
          批次的狀態是「{STATUS_LABEL[status.kind]}」。
          {status.kind !== 'generating' && detail}
        </p>
        <Progress
          aria-label='批次進度'
          className='h-1.5'
          value={progressPercent(batch) ?? (completed / total) * 100}
        />
        {sampling && (
          <div className='flex items-center gap-3 text-[0.8rem] text-muted-foreground'>
            <span className='tabular-nums'>
              目前這張圖：{sampling.stage}取樣 {sampling.step} /{' '}
              {sampling.steps}
            </span>
            <Progress
              aria-label='目前這張圖的取樣進度'
              className='w-48'
              value={(sampling.step / sampling.steps) * 100}
            />
          </div>
        )}
        {statusWork(status) && (
          <p className='text-[0.8rem] text-muted-foreground'>
            {describeCancel(batch)}
          </p>
        )}
      </div>
      <ThumbnailGrid
        aspectRatio={settings.width / settings.height}
        label='批次的圖片'
        thumbnails={thumbnails}
      />
    </Pane>
  );
};

export default GenerateStep;
