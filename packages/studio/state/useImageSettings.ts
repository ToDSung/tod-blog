'use client';

import type { Batch, ImageSettings, LoraMenu } from '@/api/types';

import { editScope, settingsOfPrompt } from '@/lib/batch';
import { useStudio } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';

/** The image settings on screen: those of the batch, or those of one prompt. */
export interface ImageSettingsSource {
  /** False for a moment while the batch is sent, other than `locked`. */
  editable: boolean;
  /** Cannot be changed here. A prompt that follows the base is locked too. */
  locked: boolean;
  /** Null for the settings of the batch. */
  promptId: string | null;
  settings: ImageSettings;
  /** The menus that the running work uses. Null when those of the library count. */
  storedMenus: LoraMenu[] | null;
  change: (changes: Partial<ImageSettings>) => void;
  /** Also right before the next render. Null when they cannot be changed any more. */
  readLatest: () => ImageSettings | null;
}

const isLocked = (
  { prompts, settings, status }: Pick<Batch, 'prompts' | 'settings' | 'status'>,
  promptId: string | null
) => {
  const scope = editScope(status, settings);
  if (promptId === null) return scope !== 'everything';
  const own = prompts.find(({ id }) => id === promptId)?.settings;
  return scope === 'nothing' || !own;
};

/** A round can leave out some prompts, so it does not store their menus. */
const isInWork = (
  { prompts, round, settings, status }: Batch,
  promptId: string | null
) => {
  if (editScope(status, settings) !== 'nothing') return false;
  // The automatic round starts after the prompts, and draws with the base.
  if (!round) return true;
  return round.groups.some(group =>
    promptId === null
      ? !prompts.find(({ id }) => id === group.promptId)?.settings
      : group.promptId === promptId
  );
};

export const useImageSettings = (
  batch: Batch,
  promptId: string | null
): ImageSettingsSource => {
  const { client, draftStore } = useStudio();
  const draft = useBatchDraft(batch);
  const { id } = batch;
  const { prompts, settings } = draft;
  const locked = isLocked(
    { prompts, settings, status: batch.status },
    promptId
  );

  return {
    editable: !locked && draft.promptsEditable,
    locked,
    promptId,
    settings: settingsOfPrompt({ prompts, settings }, promptId),
    storedMenus: isInWork(batch, promptId) ? batch.appliedMenus : null,
    change: changes => {
      if (promptId === null) {
        draft.change(changes);
        return;
      }
      const latest = draftStore.getContent(id)?.prompts ?? prompts;
      draft.changePrompts(
        latest.map(prompt =>
          prompt.id === promptId && prompt.settings
            ? { ...prompt, settings: { ...prompt.settings, ...changes } }
            : prompt
        )
      );
    },
    readLatest: () => {
      const snapshot = client.getSnapshot();
      const content = draftStore.getContent(id);
      if (snapshot.connection === 'connecting' || !content) return null;
      const status = snapshot.batches.find(other => other.id === id)?.status;
      const closed =
        !status ||
        isLocked({ ...content, status }, promptId) ||
        draftStore.getSubmission(id).running;
      return closed ? null : settingsOfPrompt(content, promptId);
    },
  };
};
