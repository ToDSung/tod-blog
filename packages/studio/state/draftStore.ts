import type { StudioClient } from '@/api/client';
import type {
  Batch,
  BatchContent,
  BatchSettings,
  ImageSettings,
  Submission,
} from '@/api/types';
import type { MenuStore } from '@/state/menuStore';

import { editScope } from '@/lib/batch';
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

/** What a submission draws, one entry for each settings. Empty without drawing. */
const drawnSettings = (
  { prompts, settings }: BatchContent,
  submission: Submission
): { prefix: string; settings: ImageSettings }[] => {
  const base = { prefix: '', settings };
  if (settings.promptMode === 'direct') return [base];
  if (submission.work === 'prompts') {
    return settings.drawAfterPrompts ? [base] : [];
  }
  const { promptIds } = submission;
  const drawn = prompts.flatMap(({ id, settings: own }, index) =>
    promptIds === null || promptIds.includes(id)
      ? [own ? { prefix: `第 ${index + 1} 則：`, settings: own } : base]
      : []
  );
  return [...new Set(drawn)];
};

export const createDraftStore = (
  client: StudioClient,
  menuStore: MenuStore
) => {
  const listeners = new Set<() => void>();
  const submissions = new Map<string, Request>();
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
    acceptsEdits: (batchId, edits, { batches }) => {
      const batch = batches.find(({ id }) => id === batchId);
      const scope = batch && editScope(batch.status, batch.settings);
      const changesBase = Object.keys(edits.settings ?? {}).length > 0;
      return scope === 'everything' || (scope === 'prompts' && !changesBase);
    },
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

  /** The newest content, also before the next render. */
  const getContent = (batchId: string) => {
    const batch = findBatch(batchId);
    return batch && applyEdits(batch, autosave.getDraft(batchId).edits);
  };

  const setSubmission = (batchId: string, submission: Request) => {
    submissions.set(batchId, submission);
    notify();
  };

  const getSubmission = (batchId: string) =>
    submissions.get(batchId) ?? NO_REQUEST;

  const clearError = (batchId: string, reason?: string) => {
    const submission = getSubmission(batchId);
    if (submission.error && (!reason || submission.error === reason)) {
      setSubmission(batchId, { ...submission, error: null });
    }
  };

  /** Shows and focuses the text that turned invalid first, and tells whether there is one. */
  const refuseInvalidText = (batchId: string) => {
    const [problem] = problems;
    if (!problem) return false;
    problem.element.focus();
    const error = problem.reason;
    setSubmission(batchId, { error, running: false });
    return true;
  };

  const refuseInvalid = (batchId: string, submission: Submission) => {
    if (refuseInvalidText(batchId)) return true;
    const content = getContent(batchId);
    if (!content) return false;
    const checked =
      submission.work === 'prompts'
        ? [{ prefix: '', settings: content.settings }]
        : drawnSettings(content, submission);
    for (const { prefix, settings } of checked) {
      const problem = describeOversize(settings);
      if (!problem) continue;
      setSubmission(batchId, { error: `${prefix}${problem}`, running: false });
      return true;
    }
    return false;
  };

  const saveMenus = async (batchId: string, submission: Submission) => {
    const content = getContent(batchId);
    if (!content) return;
    const menuIds = drawnSettings(content, submission).flatMap(({ settings }) =>
      stagesInUse(settings).flatMap(
        stage => stageSettings(settings, stage).menuIds
      )
    );
    await menuStore.saveBeforeSubmit([...new Set(menuIds)]);
  };

  /** Resolves to whether the server accepted the batch. */
  const saveThenSend = async (
    batchId: string,
    prepare: () => Promise<void>,
    send: () => Promise<void>
  ) => {
    setSubmission(batchId, { error: null, running: true });
    let error: string | null = null;
    let sent = false;
    try {
      await prepare();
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
    getContent,
    getDraft: autosave.getDraft,
    getSubmission,
    refuseInvalid,
    /** Returns what removes it, which also takes back a refusal that it caused. */
    addProblem: (problem: FieldProblem) => {
      problems.add(problem);
      return () => {
        problems.delete(problem);
        for (const batchId of submissions.keys()) {
          clearError(batchId, problem.reason);
        }
      };
    },
    saveInBackground: autosave.flushInBackground,
    change: (batchId: string, edits: BatchEdits) => {
      clearError(batchId);
      autosave.change(batchId, edits);
    },
    /** Saves the edits first, and rejects without a copy when that fails. */
    duplicate: async (batchId: string) => {
      await autosave.flush(batchId);
      return client.duplicateBatch(batchId);
    },
    regenerate: async (batchId: string, promptId: string) => {
      if (getSubmission(batchId).running || refuseInvalidText(batchId)) {
        return false;
      }
      return saveThenSend(
        batchId,
        async () => {},
        () => client.regeneratePrompt(batchId, promptId)
      );
    },
    retrySave: (batchId: string) => {
      clearError(batchId);
      autosave.flushInBackground(batchId);
      menuStore.retrySave();
    },
    submit: async (batchId: string, submission: Submission) => {
      if (
        getSubmission(batchId).running ||
        refuseInvalid(batchId, submission)
      ) {
        return false;
      }
      return saveThenSend(
        batchId,
        () => saveMenus(batchId, submission),
        () => client.submitBatch(batchId, submission)
      );
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

export type DraftStore = ReturnType<typeof createDraftStore>;
