import type { StudioClient } from '@/api/client';
import type { LoadedSnapshot } from '@/api/types';

const AUTOSAVE_DELAY_MS = 600;

export interface Draft<Edits> {
  /** Edits that the server has not confirmed yet. */
  edits: Edits | null;
  /** Why the last save failed. Only a draft with edits has one. */
  error: string | null;
}

const EMPTY_DRAFT = { edits: null, error: null };

export interface AutosaveOptions<Edits> {
  /** Names the copy of the edits that survives a reload of the tab. */
  storageKey: string;
  /** Whether the item still exists and can take the edits. Otherwise they are dropped. */
  acceptsEdits: (id: string, edits: Edits, snapshot: LoadedSnapshot) => boolean;
  /** Checks an edit of the stored copy, which can be anything. */
  isEdits: (value: unknown) => value is Edits;
  merge: (edits: Edits | null, changes: Edits) => Edits;
  onChange: () => void;
  onDrop?: (id: string, snapshot: LoadedSnapshot) => void;
  save: (id: string, edits: Edits) => Promise<void>;
}

const readStored = (storageKey: string): [string, unknown][] => {
  try {
    const stored: unknown = JSON.parse(
      sessionStorage.getItem(storageKey) ?? '{}'
    );
    return Object.entries(stored ?? {});
  } catch {
    // Without a readable copy, the data of the server is the newest.
    return [];
  }
};

const store = <Edits>(
  storageKey: string,
  drafts: ReadonlyMap<string, Draft<Edits>>
) => {
  try {
    // First, because an old copy would overwrite newer data after a reload.
    sessionStorage.removeItem(storageKey);
    if (drafts.size === 0) return;
    const edits = [...drafts].map(([id, draft]) => [id, draft.edits]);
    sessionStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries(edits))
    );
  } catch {
    // Editing and saving work without the copy.
  }
};

export const createAutosave = <Edits>(
  client: StudioClient,
  {
    acceptsEdits,
    isEdits,
    merge,
    onChange,
    onDrop,
    save,
    storageKey,
  }: AutosaveOptions<Edits>
) => {
  let drafts: ReadonlyMap<string, Draft<Edits>> = new Map(
    readStored(storageKey).flatMap(([id, edits]) =>
      isEdits(edits) ? [[id, { edits, error: null }]] : []
    )
  );
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const saves = new Map<string, Promise<void>>();
  let { connection } = client.getSnapshot();

  const getDraft = (id: string): Draft<Edits> => drafts.get(id) ?? EMPTY_DRAFT;

  const setDraft = (id: string, { edits, error }: Draft<Edits>) => {
    const next = new Map(drafts);
    if (edits) next.set(id, { edits, error });
    else next.delete(id);
    drafts = next;
    store(storageKey, drafts);
    onChange();
  };

  const saveAll = async (id: string) => {
    let { edits } = getDraft(id);
    if (edits) setDraft(id, { edits, error: null });
    while (edits) {
      try {
        await save(id, edits);
      } catch (error) {
        setDraft(id, {
          edits: getDraft(id).edits,
          error: (error as Error).message,
        });
        throw error;
      }
      // `change` replaces the object, so a different one holds newer edits.
      if (getDraft(id).edits === edits) setDraft(id, EMPTY_DRAFT);
      edits = getDraft(id).edits;
    }
  };

  /** Saves until no edit is left. Rejects when a save fails, and keeps the edits. */
  const flush = (id: string) => {
    clearTimeout(timers.get(id));
    const running = saves.get(id);
    if (running) return running;
    const saving = saveAll(id).finally(() => saves.delete(id));
    saves.set(id, saving);
    return saving;
  };

  const flushInBackground = (id: string) => {
    // The failure is already in the draft.
    flush(id).catch(() => {});
  };

  client.subscribe(() => {
    const snapshot = client.getSnapshot();
    const connected =
      connection !== 'connected' && snapshot.connection === 'connected';
    connection = snapshot.connection;
    if (snapshot.connection === 'connecting') return;
    for (const [id, { edits }] of drafts) {
      if (edits && !acceptsEdits(id, edits, snapshot)) {
        setDraft(id, EMPTY_DRAFT);
        onDrop?.(id, snapshot);
      } else if (connected) {
        // A save from before the connection can still fail.
        void Promise.allSettled([saves.get(id)]).then(() =>
          flushInBackground(id)
        );
      }
    }
  });

  return {
    flush,
    flushInBackground,
    getDraft,
    getDrafts: () => drafts,
    change: (id: string, changes: Edits) => {
      const { edits, error } = getDraft(id);
      setDraft(id, { edits: merge(edits, changes), error });
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => flushInBackground(id), AUTOSAVE_DELAY_MS)
      );
    },
  };
};
