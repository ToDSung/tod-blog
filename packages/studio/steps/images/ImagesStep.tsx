'use client';

import Button from '@tod-workspace/ui/components/Button';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Progress from '@tod-workspace/ui/components/Progress';
import { cn } from 'cn';
import { XIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { Batch, BatchImage, ImageSettings } from '@/api/types';
import type { Thumbnail } from '@/components/ThumbnailGrid';

import Pane from '@/components/Pane';
import ReferencePicture from '@/components/ReferencePicture';
import RunActions from '@/components/RunActions';
import StatusBadge from '@/components/StatusBadge';
import ThumbnailGrid from '@/components/ThumbnailGrid';
import {
  completedImages,
  completedInRound,
  currentSettings,
  hasEnded,
  placeOfPrompt,
  progressPercent,
  roundImages,
  roundTotal,
  settingsOfPrompt,
} from '@/lib/batch';
import { STAGE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { stageSettings } from '@/lib/stages';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { batchHref } from '@/state/useSelectedBatch';
import { describeCancel } from '@/steps/images/describeCancel';
import { describeRun } from '@/steps/images/describeRun';
import LargeView from '@/steps/images/LargeView';
import RecordActions from '@/steps/images/RecordActions';
import RecordDetails from '@/steps/images/RecordDetails';

interface Selection {
  id: string;
  /** Finds the neighbour once the picture is deleted. */
  index: number;
}

const ratioOf = ({ height, width }: Pick<ImageSettings, 'height' | 'width'>) =>
  width / height;

const isComplete = ({ state }: BatchImage) => state === 'complete';

const findSelected = (images: Batch['images'], selection: Selection | null) => {
  if (!selection) {
    return images.findLast(isComplete) ?? images.at(-1);
  }
  return (
    images.find(({ id }) => id === selection.id) ??
    images.slice(selection.index).find(isComplete) ??
    images.findLast(isComplete) ??
    images.at(-1)
  );
};

// Widgets that use the arrow keys themselves.
const ARROW_KEY_WIDGETS =
  'input, textarea, select, [contenteditable], [role="menu"], [role="tablist"], [role="radiogroup"], [role="slider"], [data-slot="toggle-group"]';

const OPEN_OVERLAYS = ['dialog', 'alertdialog', 'menu', 'listbox']
  .map(role => `[role="${role}"]:not([data-state="closed"])`)
  .join(', ');

export interface ImagesStepProps {
  batch: Batch;
}

const ImagesStep = ({ batch }: ImagesStepProps) => {
  const { client } = useStudio();
  const snapshot = useSnapshot();
  const { images, name, prompts, round, status } = batch;
  const { reference } = batch.settings;
  const ended = hasEnded(status);
  const total = roundTotal(batch);
  const counted = ended ? images : roundImages(batch);
  const completed = ended ? completedImages(batch) : completedInRound(batch);
  const incomplete = counted.length - completed;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const largeViewOpenerRef = useRef<HTMLElement>(null);
  const [showsDetails, setShowsDetails] = useState(false);
  const [enlarged, setEnlarged] = useState(false);

  // Null follows the newest picture.
  const [selection, setSelection] = useState<Selection | null>(() =>
    ended && images.length > 0 ? { id: images[0].id, index: 0 } : null
  );
  const selected = findSelected(images, selection);
  const place = selected ? images.indexOf(selected) + 1 : 0;

  const select = (id: string) =>
    setSelection({ id, index: images.findIndex(image => image.id === id) });

  const openLargeView = (id: string, opener: HTMLElement | null) => {
    largeViewOpenerRef.current = opener;
    select(id);
    setEnlarged(true);
  };

  const showDetails = (id: string) => {
    // The grid gets narrower, which can move the thumbnail out of view.
    flushSync(() => {
      select(id);
      setShowsDetails(true);
    });
    gridRef.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  };

  const focusSelected = () => {
    const thumbnail = gridRef.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]'
    );
    (thumbnail ?? headingRef.current)?.focus();
  };

  const returnFocus = () => {
    const opener = largeViewOpenerRef.current;
    if (opener?.isConnected) opener.focus();
    else focusSelected();
  };

  const closeDetails = () => {
    flushSync(() => setShowsDetails(false));
    focusSelected();
  };

  const neighbour = (offset: -1 | 1) => {
    const shown = enlarged ? images.filter(isComplete) : images;
    const index = shown.findIndex(({ id }) => id === selected?.id);
    return index < 0 ? undefined : shown[index + offset];
  };

  const move = (offset: -1 | 1) => {
    const next = neighbour(offset);
    if (!next) return;
    const buttonsAt = (index: number) => [
      ...(gridRef.current?.children[index]?.querySelectorAll('button') ?? []),
    ];
    const focused = buttonsAt(place - 1).findIndex(
      element => element === document.activeElement
    );
    const nextButtons = buttonsAt(images.indexOf(next));
    select(next.id);
    nextButtons[0]?.scrollIntoView({ block: 'nearest' });
    nextButtons[focused]?.focus();
  };

  // On the document, because the focus can be anywhere, also outside this step.
  const moveWithKey = useEffectEvent((event: KeyboardEvent) => {
    const {
      altKey,
      ctrlKey,
      defaultPrevented,
      key,
      metaKey,
      shiftKey,
      target,
    } = event;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
    if (defaultPrevented || altKey || ctrlKey || metaKey || shiftKey) return;
    if (target instanceof Element && target.closest(ARROW_KEY_WIDGETS)) return;
    const overlays = document.querySelectorAll(OPEN_OVERLAYS).length;
    if (overlays > (enlarged ? 1 : 0)) return;
    event.preventDefault();
    move(key === 'ArrowLeft' ? -1 : 1);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => moveWithKey(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // The button that led here, or that changed the status, is often gone.
  const isEmpty = images.length === 0;
  useEffect(() => {
    if (document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, [isEmpty, status.kind]);

  const detail = describeRun(batch, snapshot);
  const settings = currentSettings(batch);
  const sampling = status.kind === 'generating' && {
    stage: settings.secondStage.enabled ? STAGE_LABEL[status.stage] : '',
    step: status.samplingStep,
    steps: stageSettings(settings, status.stage).steps,
  };

  // The planned total would count deleted pictures as missing.
  const roundName = round && round.number > 1 ? `第 ${round.number} 輪` : '';
  const count = !ended
    ? `${roundName}已完成 ${completed} 張，共 ${total} 張。`
    : completed > 0
      ? `共 ${completed} 張圖片。`
      : '沒有圖片。';

  const upcoming = ended
    ? []
    : (round?.groups ?? []).flatMap(({ imageCount, promptId }) => {
        const drawn = counted.filter(image => image.promptId === promptId);
        const aspectRatio = ratioOf(settingsOfPrompt(batch, promptId));
        return Array.from(
          { length: Math.max(0, imageCount - drawn.length) },
          () => aspectRatio
        );
      });
  const placeCount = images.length + upcoming.length;
  const thumbnails = [
    ...images.map(({ id, record, state }, index): Thumbnail => {
      const label = `第 ${index + 1} 張`;
      const aspectRatio = ratioOf(record);
      return state === 'complete'
        ? { kind: 'image', aspectRatio, id, label, src: client.imageUrl(id) }
        : { kind: 'incomplete', aspectRatio, id, label: `${label}，未完成` };
    }),
    ...upcoming.map((aspectRatio, index): Thumbnail => {
      const place = images.length + index;
      const id = `pending-${place}`;
      if (index === 0 && status.kind === 'generating') {
        return { kind: 'current', aspectRatio, id, label: '生圖中' };
      }
      if (index === 0 && status.kind === 'paused') {
        return { kind: 'current', aspectRatio, id, label: '暫停' };
      }
      return { kind: 'pending', aspectRatio, id, label: String(place + 1) };
    }),
  ];

  const src =
    selected?.state === 'complete' ? client.imageUrl(selected.id) : undefined;
  const aspectRatio = selected && ratioOf(selected.record);
  const promptPlace = selected ? placeOfPrompt(prompts, selected.promptId) : 0;

  // Otherwise the view would open by itself when the next picture arrives.
  if (enlarged && !src) setEnlarged(false);

  return (
    <div
      className={cn(
        'grid min-h-0 flex-1 gap-4',
        showsDetails && 'grid-cols-[minmax(0,1fr)_25rem]'
      )}
    >
      <Pane label='進度與縮圖'>
        <div className='flex flex-wrap items-start gap-x-6 gap-y-3'>
          <div className='flex min-w-64 flex-1 flex-col gap-2.5'>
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
          {reference && (
            <div className='flex max-w-64 min-w-0 items-center gap-3'>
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
        </div>
        {placeCount > 0 && (
          <ThumbnailGrid
            ref={gridRef}
            label='批次的圖片'
            selectedId={selected?.id}
            thumbnails={thumbnails}
            onOpen={id => openLargeView(id, null)}
            onShowDetails={showDetails}
          />
        )}
      </Pane>
      {showsDetails && (
        <Pane
          footer={
            selected && (
              <RecordActions
                batchName={name}
                deletable={ended}
                imageId={selected.id}
                place={place}
                src={src}
              />
            )
          }
          header={
            <>
              <h3 className='text-base font-semibold tabular-nums'>
                {selected ? `第 ${place} 張的詳細資料` : '詳細資料'}
              </h3>
              <IconButton
                aria-label='關閉詳細資料'
                className='ml-auto'
                variant='ghost'
                onClick={closeDetails}
              >
                <XIcon />
              </IconButton>
            </>
          }
          label='詳細資料'
        >
          {selected && src && (
            <button
              aria-label={`放大第 ${place} 張圖片`}
              className='shrink-0 cursor-zoom-in self-center overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-card'
              style={{
                aspectRatio,
                width: `min(100%, min(20rem, 40dvh) * ${aspectRatio})`,
              }}
              type='button'
              onClick={event => openLargeView(selected.id, event.currentTarget)}
            >
              <img alt='' className='size-full object-contain' src={src} />
            </button>
          )}
          {selected?.state === 'incomplete' && (
            <p className='text-sm leading-relaxed text-pretty text-warning'>
              這張圖未完成，只有紀錄，沒有圖片。
            </p>
          )}
          {selected ? (
            <>
              {selected.promptId && promptPlace > 0 && (
                <Button
                  asChild
                  className='h-auto self-start px-0 underline'
                  size='sm'
                  variant='link'
                >
                  <Link
                    href={batchHref(batch.id, {
                      promptId: selected.promptId,
                      step: 'confirm',
                    })}
                  >
                    第 {promptPlace} 則提示詞
                  </Link>
                </Button>
              )}
              <RecordDetails record={selected.record} />
            </>
          ) : (
            <p className='text-sm leading-relaxed text-pretty text-muted-foreground'>
              {ended ? '這個批次沒有圖片。' : '圖片完成後會顯示在這裡。'}
            </p>
          )}
        </Pane>
      )}
      {selected && src && (
        <LargeView
          actions={
            <RecordActions
              batchName={name}
              deletable={ended}
              imageId={selected.id}
              place={place}
              src={src}
              withoutNote
            />
          }
          hasNext={neighbour(1) !== undefined}
          hasPrevious={neighbour(-1) !== undefined}
          open={enlarged}
          place={place}
          referenceSrc={
            reference ? client.referenceUrl(reference.id) : undefined
          }
          src={src}
          title={`第 ${place} 張，共 ${placeCount} 張`}
          onClose={() => setEnlarged(false)}
          onMove={move}
          onReturnFocus={returnFocus}
        />
      )}
    </div>
  );
};

export default ImagesStep;
