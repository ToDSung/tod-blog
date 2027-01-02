'use client';

import { useEffect, useSyncExternalStore } from 'react';

import type { Batch, BatchSettings, Prompt, Submission } from '@/api/types';

import { editScope } from '@/lib/batch';
import { applyEdits } from '@/state/draftStore';
import { useStudio } from '@/state/StudioProvider';

/** The batch as the user edits it. Its edits are saved automatically. */
export const useBatchDraft = (batch: Batch) => {
  const { draftStore } = useStudio();
  const { id, status } = batch;
  const getDraft = () => draftStore.getDraft(id);
  const getDefaultsRequest = () => draftStore.getDefaultsRequest(id);
  const getSubmission = () => draftStore.getSubmission(id);
  const { edits, error } = useSyncExternalStore(
    draftStore.subscribe,
    getDraft,
    getDraft
  );
  const submission = useSyncExternalStore(
    draftStore.subscribe,
    getSubmission,
    getSubmission
  );
  const defaultsRequest = useSyncExternalStore(
    draftStore.subscribe,
    getDefaultsRequest,
    getDefaultsRequest
  );

  const scope = editScope(status, batch.settings);

  useEffect(() => () => draftStore.saveInBackground(id), [draftStore, id]);

  return {
    ...applyEdits(batch, edits),
    defaultsError: defaultsRequest.error,
    /** The settings of the batch, and everything else that is not in the prompts. */
    editable: scope === 'everything' && !submission.running,
    hasUnsavedEdits: edits !== null,
    /** The prompts and the settings of each one. */
    promptsEditable: scope !== 'nothing' && !submission.running,
    saveError: error,
    savingDefaults: defaultsRequest.running,
    submitError: submission.error,
    change: (settings: Partial<BatchSettings>) =>
      draftStore.change(id, { settings }),
    changePrompts: (prompts: Prompt[]) => draftStore.change(id, { prompts }),
    refuseInvalid: (next: Submission) => draftStore.refuseInvalid(id, next),
    regenerate: (promptId: string) => draftStore.regenerate(id, promptId),
    /** Saves the edits of the menus too. */
    retrySave: () => draftStore.retrySave(id),
    saveAsDefaults: () => draftStore.saveAsDefaults(id),
    scope,
    submit: (next: Submission) => draftStore.submit(id, next),
  };
};
