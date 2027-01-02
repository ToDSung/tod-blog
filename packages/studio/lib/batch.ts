import type {
  Batch,
  BatchSettings,
  BatchStatus,
  Engine,
  ImageSettings,
  PendingWork,
  Prompt,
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

/** Only an ended batch can lose a picture, because resuming would draw it again. */
export const hasEnded = (status: BatchStatus) =>
  status.kind === 'done' || status.kind === 'cancelled';

/**
 * What the user can change in a batch, as FR-9.3 of the Studio spec says.
 * `prompts` includes the settings of each prompt, but not those of the batch.
 */
export type EditScope = 'everything' | 'nothing' | 'prompts';

export const editScope = (
  status: BatchStatus,
  { promptMode }: Pick<BatchSettings, 'promptMode'>
): EditScope => {
  if (status.kind === 'draft' || status.kind === 'review') return 'everything';
  return hasEnded(status) && promptMode === 'generate' ? 'prompts' : 'nothing';
};

/** Any other batch has to be cancelled first. */
export const canBeDeleted = (status: BatchStatus) =>
  statusWork(status) === null || status.kind === 'interrupted';

export const completedImages = ({ images }: Pick<Batch, 'images'>) =>
  images.filter(image => image.state === 'complete').length;

/** The images of the current round. */
export const roundImages = ({ images, round }: Batch) =>
  images.filter(image => image.round === round?.number);

export const completedInRound = (batch: Batch) =>
  completedImages({ images: roundImages(batch) });

export const roundTotal = ({ round }: Batch) =>
  (round?.groups ?? []).reduce((sum, { imageCount }) => sum + imageCount, 0);

/** The settings that a prompt draws with. Null stands for the direct mode. */
export const settingsOfPrompt = (
  { prompts, settings }: Pick<Batch, 'prompts' | 'settings'>,
  promptId: string | null
): ImageSettings =>
  prompts.find(({ id }) => id === promptId)?.settings ?? settings;

/** The settings of the image that is drawn now or next. */
export const currentSettings = (batch: Batch) => {
  const images = roundImages(batch);
  const group = batch.round?.groups.find(({ imageCount, promptId }) => {
    const own = images.filter(image => image.promptId === promptId);
    return completedImages({ images: own }) < imageCount;
  });
  return settingsOfPrompt(batch, group?.promptId ?? null);
};

export const placeOfPrompt = (prompts: Prompt[], promptId: string | null) =>
  prompts.findIndex(({ id }) => id === promptId) + 1;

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
  const drawn =
    completedInRound(batch) +
    sampledFraction(batch.status, currentSettings(batch));
  return (drawn / roundTotal(batch)) * 100;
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
