import type { StudioClient } from '@/api/client';
import type { Batch, BatchContent, BatchSettings, Work } from '@/api/types';
import type { MenuStore } from '@/state/menuStore';

import { acceptsEdits } from '@/lib/batch';
import { reportDroppedEdits } from '@/lib/feedback';
import { describeOversize, stageSettings, stagesInUse } from '@/lib/stages';
import { createAutosave } from '@/state/autosave';
import { isBatchEdits } from '@/state/storedEdits';

export interface BatchEdits {
  prompts?: BatchContent['prompts'];
  settings?: Partial<BatchSettings>;
}

/** An invalid text in a field that is on screen. */
export interface FieldProblem {
  element: HTMLElement;
  reason: string;
}

interface Request {
  error: string | null;
  running: boolean;
}

const NO_REQUEST: Request = { error: null, running: false };

export const applyEdits = (
  { prompts, settings }: Batch,
  edits: BatchEdits | null
): BatchContent => ({
  prompts: edits?.prompts ?? prompts,
  settings: { ...settings, ...edits?.settings },
});

export const createDraftStore = (
  client: StudioClient,
  menuStore: MenuStore
) => {
  const listeners = new Set<() => void>();
  const submissions = new Map<string, Request>();
  const defaultsRequests = new Map<string, Request>();
  const problems = new Set<FieldProblem>();

  const notify = () => listeners.forEach(listener => listener());

  const findBatch = (batchId: string) => {
    const snapshot = client.getSnapshot();
    return snapshot.connection === 'connecting'
      ? undefined
      : snapshot.batches.find(({ id }) => id === batchId);
  };

  const autosave = createAutosave<BatchEdits>(client, {
    storageKey: 'studio-batch-edits',
    isEdits: isBatchEdits,
    acceptsEdits: (batchId, { batches }) =>
      batches.some(({ id, status }) => id === batchId && acceptsEdits(status)),
    merge: (edits, { prompts, settings }) => ({
      prompts: prompts ?? edits?.prompts,
      settings: { ...edits?.settings, ...settings },
    }),
    onChange: notify,
    onDrop: (batchId, { batches }) => {
      // Our own submit saves first, so the batch was locked elsewhere.
      const batch = batches.find(({ id }) => id === batchId);
      if (batch) reportDroppedEdits(batch.name);
    },
    save: async (batchId, edits) => {
      const batch = findBatch(batchId);
      if (batch) await client.saveBatch(batchId, applyEdits(batch, edits));
    },
  });

  const setSubmission = (batchId: string, submission: Request) => {
    submissions.set(batchId, submission);
    notify();
  };

  const getSubmission = (batchId: string) =>
    submissions.get(batchId) ?? NO_REQUEST;

  const setDefaultsRequest = (batchId: string, request: Request) => {
    defaultsRequests.set(batchId, request);
    notify();
  };

  const getDefaultsRequest = (batchId: string) =>
    defaultsRequests.get(batchId) ?? NO_REQUEST;

  const clearErrors = (batchId: string, reason?: string) => {
    for (const requests of [submissions, defaultsRequests]) {
      const request = requests.get(batchId);
      if (request?.error && (!reason || request.error === reason)) {
        requests.set(batchId, { ...request, error: null });
        notify();
      }
    }
  };

  /** Focuses the text that turned invalid first, and returns its reason. */
  const focusInvalidText = () => {
    const [problem] = problems;
    problem?.element.focus();
    return problem?.reason;
  };

  /** Shows the invalid text, and tells whether there is one. */
  const refuseInvalidText = (batchId: string) => {
    const error = focusInvalidText();
    if (!error) return false;
    setSubmission(batchId, { error, running: false });
    return true;
  };

  const refuseInvalid = (batchId: string) => {
    if (refuseInvalidText(batchId)) return true;
    const batch = findBatch(batchId);
    if (!batch) return false;
    const { settings } = applyEdits(batch, autosave.getDraft(batchId).edits);
    const error = describeOversize(settings);
    if (error) setSubmission(batchId, { error, running: false });
    return error !== null;
  };

  const saveMenus = async (batchId: string) => {
    const batch = findBatch(batchId);
    if (!batch) return;
    const { settings } = applyEdits(batch, autosave.getDraft(batchId).edits);
    const menuIds = stagesInUse(settings).flatMap(
      stage => stageSettings(settings, stage).menuIds
    );
    await menuStore.saveBeforeSubmit([...new Set(menuIds)]);
  };

  /** Resolves to whether the server accepted the batch. */
  const saveThenSend = async (
    batchId: string,
    work: Work,
    refuse: (batchId: string) => boolean,
    send: () => Promise<void>
  ) => {
    if (getSubmission(batchId).running) return false;
    if (refuse(batchId)) return false;
    setSubmission(batchId, { error: null, running: true });
    let error: string | null = null;
    let sent = false;
    try {
      if (work === 'images') await saveMenus(batchId);
      const saved = await autosave.flush(batchId).then(
        () => true,
        // The failure is already in the draft.
        () => false
      );
      if (saved) {
        await send();
        sent = true;
      }
    } catch (failure) {
      error = (failure as Error).message;
    }
    setSubmission(batchId, { error, running: false });
    return sent;
  };

  return {
    getDraft: autosave.getDraft,
    getDefaultsRequest,
    getSubmission,
    refuseInvalid,
    /** Returns what removes it, which also takes back a refusal that it caused. */
    addProblem: (problem: FieldProblem) => {
      problems.add(problem);
      return () => {
        problems.delete(problem);
        for (const batchId of [
          ...submissions.keys(),
          ...defaultsRequests.keys(),
        ]) {
          clearErrors(batchId, problem.reason);
        }
      };
    },
    saveInBackground: autosave.flushInBackground,
    change: (batchId: string, edits: BatchEdits) => {
      clearErrors(batchId);
      autosave.change(batchId, edits);
    },
    /** Saves the edits first, and rejects without a copy when that fails. */
    duplicate: async (batchId: string) => {
      await autosave.flush(batchId);
      return client.duplicateBatch(batchId);
    },
    regenerate: (batchId: string, promptId: string) =>
      saveThenSend(batchId, 'prompts', refuseInvalidText, () =>
        client.regeneratePrompt(batchId, promptId)
      ),
    retrySave: (batchId: string) => {
      clearErrors(batchId);
      autosave.flushInBackground(batchId);
      menuStore.retrySave();
    },
    /** Saves the edits first. Resolves to whether the server took the defaults. */
    saveAsDefaults: async (batchId: string) => {
      if (getDefaultsRequest(batchId).running) return false;
      let error = focusInvalidText() ?? null;
      if (!error) {
        setDefaultsRequest(batchId, { error, running: true });
        try {
          await autosave.flush(batchId);
          await client.saveAsDefaults(batchId);
        } catch (failure) {
          error = (failure as Error).message;
        }
      }
      setDefaultsRequest(batchId, { error, running: false });
      return error === null;
    },
    submit: (batchId: string, work: Work) =>
      saveThenSend(batchId, work, refuseInvalid, () =>
        client.submitBatch(batchId, work)
      ),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

export type DraftStore = ReturnType<typeof createDraftStore>;
