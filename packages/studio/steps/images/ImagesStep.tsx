'use client';

import Progress from '@tod-workspace/ui/components/Progress';
import { useEffect, useRef, useState } from 'react';

import type { Batch } from '@/api/types';
import type { Thumbnail } from '@/components/ThumbnailGrid';

import Pane from '@/components/Pane';
import PictureButton from '@/components/PictureButton';
import ReferencePicture from '@/components/ReferencePicture';
import RunActions from '@/components/RunActions';
import StatusBadge from '@/components/StatusBadge';
import ThumbnailGrid from '@/components/ThumbnailGrid';
import {
  completedImages,
  hasEnded,
  plannedImages,
  progressPercent,
} from '@/lib/batch';
import { STAGE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { stageSettings } from '@/lib/stages';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { describeCancel } from '@/steps/images/describeCancel';
import { describeRun } from '@/steps/images/describeRun';
import RecordActions from '@/steps/images/RecordActions';
import RecordDetails from '@/steps/images/RecordDetails';

interface Selection {
  id: string;
  /** Finds the neighbour once the picture is deleted. */
  index: number;
}

const findSelected = (images: Batch['images'], selection: Selection | null) => {
  if (!selection) {
    return (
      images.findLast(({ state }) => state === 'complete') ?? images.at(-1)
    );
  }
  return (
    images.find(({ id }) => id === selection.id) ??
    images.at(Math.min(selection.index, images.length - 1))
  );
};

export interface ImagesStepProps {
  batch: Batch;
}

const ImagesStep = ({ batch }: ImagesStepProps) => {
  const { client } = useStudio();
  const snapshot = useSnapshot();
  const { images, name, settings, status } = batch;
  const { reference } = settings;
  const ended = hasEnded(status);
  const total = plannedImages(batch);
  const completed = completedImages(batch);
  const incomplete = images.length - completed;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Null follows the newest picture.
  const [selection, setSelection] = useState<Selection | null>(() =>
    ended && images.length > 0 ? { id: images[0].id, index: 0 } : null
  );
  const selected = findSelected(images, selection);
  const place = selected ? images.indexOf(selected) + 1 : 0;

  const select = (id: string) =>
    setSelection({ id, index: images.findIndex(image => image.id === id) });

  // The button that led here, or that changed the status, is often gone.
  const isEmpty = images.length === 0;
  useEffect(() => {
    if (document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [isEmpty, status.kind]);

  const detail = describeRun(batch, snapshot);
  const sampling = status.kind === 'generating' && {
    stage: settings.secondStage.enabled ? STAGE_LABEL[status.stage] : '',
    step: status.samplingStep,
    steps: stageSettings(settings, status.stage).steps,
  };

  // The planned total would count deleted pictures as missing.
  const count = !ended
    ? `已完成 ${completed} 張，共 ${total} 張。`
    : completed > 0
      ? `共 ${completed} 張圖片。`
      : '沒有圖片。';

  const placeCount = ended ? images.length : total;
  const thumbnails = Array.from(
    { length: placeCount },
    (_, index): Thumbnail => {
      const image = images.at(index);
      const label = `第 ${index + 1} 張`;
      if (image?.state === 'complete') {
        const { id } = image;
        return { kind: 'image', id, label, src: client.imageUrl(id) };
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
    }
  );

  const aspectRatio = settings.width / settings.height;

  return (
    <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_25rem] gap-4'>
      <Pane label='進度與縮圖'>
        <div className='flex flex-col gap-2.5'>
          <div className='flex min-h-8 items-center gap-2.5'>
            <h2
              ref={headingRef}
              className='truncate text-base font-semibold outline-none'
              tabIndex={-1}
              title={name}
            >
              {name}
            </h2>
            <StatusBadge status={status} />
            <div className='ml-auto min-w-0'>
              <RunActions batch={batch} />
            </div>
          </div>
          <p className='text-sm tabular-nums'>
            {count}
            {detail}
            {incomplete > 0 && `有 ${incomplete} 張只有紀錄，沒有圖片。`}
          </p>
          <p aria-live='polite' className='sr-only'>
            批次的狀態是「{STATUS_LABEL[status.kind]}」。
            {status.kind !== 'generating' && detail}
          </p>
          {!ended && (
            <Progress
              aria-label='批次進度'
              className='h-1.5'
              value={progressPercent(batch) ?? (completed / total) * 100}
            />
          )}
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
          {!ended && (
            <p className='text-[0.8rem] text-muted-foreground'>
              {describeCancel(batch)}
            </p>
          )}
        </div>
        {placeCount > 0 && (
          <ThumbnailGrid
            aspectRatio={aspectRatio}
            label='批次的圖片'
            selectedId={selected?.id}
            thumbnails={thumbnails}
            onSelect={select}
          />
        )}
      </Pane>
      <Pane
        footer={
          selected && (
            <RecordActions
              batchName={name}
              deletable={ended}
              imageId={selected.id}
              place={place}
            />
          )
        }
        label='圖片與紀錄'
      >
        {reference && (
          <div className='flex items-center gap-3'>
            <ReferencePicture reference={reference} />
            <div className='min-w-0 text-[0.8rem] leading-relaxed'>
              <h3 className='font-medium'>參考圖</h3>
              <p
                className='truncate text-muted-foreground'
                title={reference.fileName}
              >
                {reference.fileName}
              </p>
            </div>
          </div>
        )}
        {selected?.state === 'complete' && (
          <PictureButton
            className='self-center'
            comparison={
              reference
                ? { name: '參考圖', src: client.referenceUrl(reference.id) }
                : undefined
            }
            downloadName={`${name} 第 ${place} 張.png`}
            name={`第 ${place} 張圖片`}
            src={client.imageUrl(selected.id)}
            style={{
              aspectRatio,
              width: `min(100%, min(20rem, 40dvh) * ${aspectRatio})`,
            }}
            // Otherwise the next finished picture would take its place.
            onOpen={() => select(selected.id)}
          />
        )}
        {selected?.state === 'incomplete' && (
          <p className='text-sm leading-relaxed text-pretty text-warning'>
            這張圖未完成，只有紀錄，沒有圖片。
          </p>
        )}
        {selected ? (
          <RecordDetails place={place} record={selected.record} />
        ) : (
          <p className='text-sm leading-relaxed text-pretty text-muted-foreground'>
            {ended ? '這個批次沒有圖片。' : '圖片完成後會顯示在這裡。'}
          </p>
        )}
      </Pane>
    </div>
  );
};

export default ImagesStep;
