import type {
  Batch,
  BatchStatus,
  Engine,
  PendingWork,
  StudioData,
  Work,
} from '@/api/types';

import { sampledFraction } from '@/lib/stages';

export const ENGINE_FOR_WORK: Record<Work, Engine> = {
  prompts: 'basalt',
  images: 'comfyUi',
};

export const pendingWork = (status: BatchStatus): PendingWork | null => {
  switch (status.kind) {
    case 'prompting':
      return { work: 'prompts', regeneratingId: status.regeneratingId };
    case 'generating':
      return { work: 'images' };
    case 'queued':
    case 'paused':
    case 'interrupted':
      return status.work === 'prompts'
        ? { work: 'prompts', regeneratingId: status.regeneratingId }
        : { work: 'images' };
    default:
      return null;
  }
};

export const statusWork = (status: BatchStatus): Work | null =>
  pendingWork(status)?.work ?? null;

/** The engine that the batch holds, not the one it is waiting for. */
export const heldEngine = (status: BatchStatus): Engine | null => {
  const work = statusWork(status);
  if (!work || status.kind === 'queued' || status.kind === 'interrupted') {
    return null;
  }
  return ENGINE_FOR_WORK[work];
};

type PlannedBatch = Pick<Batch, 'prompts' | 'settings' | 'status'>;

export const acceptsEdits = (status: BatchStatus) =>
  status.kind === 'draft' || status.kind === 'review';

/** Only an ended batch can lose a picture, because resuming would draw it again. */
export const hasEnded = (status: BatchStatus) =>
  status.kind === 'done' || status.kind === 'cancelled';

/** Any other batch has to be cancelled first. */
export const canBeDeleted = (status: BatchStatus) =>
  acceptsEdits(status) || hasEnded(status) || status.kind === 'interrupted';

export const plannedPrompts = ({ prompts, settings, status }: PlannedBatch) => {
  if (settings.promptMode === 'direct') return 1;
  const hasWholeList =
    status.kind !== 'draft' && statusWork(status) !== 'prompts';
  return hasWholeList ? prompts.length : settings.promptCount;
};

export const plannedImages = (batch: PlannedBatch) =>
  plannedPrompts(batch) * batch.settings.imagesPerPrompt;

export const completedImages = (batch: Batch) =>
  batch.images.filter(image => image.state === 'complete').length;

/** For a batch outside the queue, the one that it would wait for. */
export const batchAhead = (
  { batches, queue }: Pick<StudioData, 'batches' | 'queue'>,
  batchId: string
) => {
  const place = queue.indexOf(batchId);
  const ahead = queue.slice(0, place === -1 ? queue.length : place).at(-1);
  return batches.find(batch => batch.id === ahead);
};

/** Null when the batch has no prompts to produce. */
export const promptProgress = ({ prompts, settings, status }: Batch) => {
  const pending = pendingWork(status);
  if (pending?.work !== 'prompts') return null;
  return pending.regeneratingId === null
    ? { done: prompts.length, total: settings.promptCount }
    : { done: 0, total: 1 };
};

/** From 0 to 100, or null when the batch is not working through anything. */
export const progressPercent = (batch: Batch) => {
  if (!statusWork(batch.status) || batch.status.kind === 'interrupted') {
    return null;
  }
  const prompts = promptProgress(batch);
  if (prompts) return (prompts.done / prompts.total) * 100;
  const drawn = completedImages(batch) + sampledFraction(batch);
  return (drawn / plannedImages(batch)) * 100;
};

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export const formatGib = (mib: number) => `${(mib / 1024).toFixed(1)} GiB`;
