import type { StudioClient } from '@/api/client';
import type {
  Batch,
  PromptFile,
  PromptPreview,
  ReferenceImage,
  Stage,
  StudioData,
  StudioSnapshot,
} from '@/api/types';

const RECONNECT_DELAY_MS = 1000;

export const UNREACHABLE = '無法連線到 Studio server。';

type Method = 'DELETE' | 'GET' | 'POST' | 'PUT';

/** The sampling step comes apart from the batches, whose status always says 0. */
interface SamplingProgress {
  batchId: string;
  samplingStep: number;
  stage: Stage;
}

/** The first message of a connection has every part, and later ones what changed. */
interface Message extends Partial<StudioData> {
  progress?: SamplingProgress | null;
  revision: number;
}

const withProgress = (
  batches: Batch[],
  progress: SamplingProgress | null
): Batch[] => {
  if (!progress) return batches;
  const { batchId, samplingStep, stage } = progress;
  return batches.map(batch =>
    batch.id === batchId && batch.status.kind === 'generating'
      ? { ...batch, status: { kind: 'generating', samplingStep, stage } }
      : batch
  );
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // An answer without a body, or one that does not come from the server.
    return null;
  }
};

const describeError = (status: number, answer: unknown) => {
  const message = (answer as { message?: unknown } | null)?.message;
  return typeof message === 'string'
    ? message
    : `Studio server 回應錯誤，狀態碼是 ${status}。`;
};

const request = async (method: Method, path: string, body?: unknown) => {
  const isFile = body instanceof Blob;
  let response: Response;
  let text: string;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && {
        body: isFile ? body : JSON.stringify(body),
      }),
      ...(body !== undefined &&
        !isFile && { headers: { 'Content-Type': 'application/json' } }),
    });
    text = await response.text();
  } catch {
    throw new Error(UNREACHABLE);
  }
  const answer = parseJson(text);
  if (!response.ok) throw new Error(describeError(response.status, answer));
  return { answer, revision: Number(response.headers.get('studio-revision')) };
};

const ask = async <Answer>(method: Method, path: string, body?: unknown) =>
  (await request(method, path, body)).answer as Answer;

const batchPath = (batchId: string) =>
  `/batches/${encodeURIComponent(batchId)}`;

const menuPath = (menuId: string) => `/menus/${encodeURIComponent(menuId)}`;

const imagePath = (imageId: string) => `/images/${encodeURIComponent(imageId)}`;

/** Connects at once, and stays connected as long as the page is open. */
export const createHttpClient = (): StudioClient => {
  const listeners = new Set<() => void>();
  const waiting = new Set<{ revision: number; resolve: () => void }>();
  let snapshot: StudioSnapshot = { connection: 'connecting' };
  /** As it came, so without the sampling step. */
  let data: StudioData | null = null;
  let progress: SamplingProgress | null = null;
  let batches: Batch[] = [];
  let revision = 0;

  const publish = (next: StudioSnapshot) => {
    snapshot = next;
    listeners.forEach(listener => listener());
  };

  const receive = (message: Message) => {
    const {
      progress: newProgress,
      revision: newRevision,
      ...changes
    } = message;
    revision = newRevision;
    const hasProgress = newProgress !== undefined;
    const hasChanges = hasProgress || Object.keys(changes).length > 0;
    if (hasChanges || snapshot.connection !== 'connected') {
      data = { ...data, ...changes } as StudioData;
      if (hasProgress) progress = newProgress;
      if (hasProgress || changes.batches) {
        batches = withProgress(data.batches, progress);
      }
      publish({ ...data, batches, connection: 'connected' });
    }
    for (const entry of waiting) {
      if (entry.revision > revision) continue;
      waiting.delete(entry);
      entry.resolve();
    }
  };

  const connect = () => {
    const source = new EventSource('/api/events');
    source.onmessage = ({ data: text }: MessageEvent<string>) =>
      receive(JSON.parse(text) as Message);
    source.onerror = () => {
      if (snapshot.connection === 'connected') {
        publish({ ...snapshot, connection: 'lost' });
      }
      // The browser only connects again by itself when there was no answer.
      if (source.readyState === EventSource.CLOSED) {
        setTimeout(connect, RECONNECT_DELAY_MS);
      }
    };
  };
  connect();

  /** Waits until the snapshot has the result, also across a lost connection. */
  const write = async <Answer>(
    method: Method,
    path: string,
    body?: unknown
  ) => {
    const result = await request(method, path, body);
    if (result.revision > revision) {
      await new Promise<void>(resolve => {
        waiting.add({ revision: result.revision, resolve });
      });
    }
    return result.answer as Answer;
  };

  const create = async (path: string) =>
    (await write<{ id: string }>('POST', path)).id;

  return {
    getSnapshot: () => snapshot,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    readEngineOutput: () => ask<string[]>('GET', '/engine/output'),
    retryEngine: () => write('POST', '/engine/retry'),
    startEngine: engine => write('POST', '/engine/start', { engine }),
    stopEngine: () => write('POST', '/engine/stop'),

    cancelBatch: batchId => write('POST', `${batchPath(batchId)}/cancel`),
    continuePausedBatch: batchId =>
      write('POST', `${batchPath(batchId)}/continue`),
    createBatch: () => create('/batches'),
    deleteBatch: batchId => write('DELETE', batchPath(batchId)),
    regeneratePrompt: (batchId, promptId) =>
      write(
        'POST',
        `${batchPath(batchId)}/prompts/${encodeURIComponent(promptId)}/regenerate`
      ),
    renameBatch: (batchId, name) =>
      write('PUT', `${batchPath(batchId)}/name`, { name }),
    resumeBatch: batchId => write('POST', `${batchPath(batchId)}/resume`),
    saveBatch: (batchId, content) => write('PUT', batchPath(batchId), content),
    submitBatch: (batchId, work) =>
      write('POST', `${batchPath(batchId)}/submit`, { work }),

    listPromptFiles: () => ask<PromptFile[]>('GET', '/prompt-files'),
    previewPrompts: ({ dynamicSeed, userPrompt }) =>
      ask<PromptPreview>('POST', '/prompts/preview', {
        dynamicSeed,
        userPrompt,
      }),
    readPromptFile: async fileId => {
      const path = `/prompt-files/${encodeURIComponent(fileId)}`;
      return (await ask<{ text: string }>('GET', path)).text;
    },
    saveTemplate: template => write('PUT', '/templates', template),
    referenceUrl: referenceId =>
      `/api/references/${encodeURIComponent(referenceId)}`,
    // The snapshot has no references, so there is nothing to wait for.
    uploadReference: file =>
      ask<ReferenceImage>(
        'POST',
        `/references?fileName=${encodeURIComponent(file.name)}`,
        file
      ),

    createMenu: () => create('/menus'),
    deleteMenu: menuId => write('DELETE', menuPath(menuId)),
    duplicateMenu: menuId => create(`${menuPath(menuId)}/duplicate`),
    renameMenu: (menuId, name) =>
      write('PUT', `${menuPath(menuId)}/name`, { name }),
    reorderMenus: menuIds => write('PUT', '/menus/order', { menuIds }),
    rescanLoras: () => write('POST', '/loras/rescan'),
    saveMenu: (menuId, content) => write('PUT', menuPath(menuId), content),

    deleteImage: imageId => write('DELETE', imagePath(imageId)),
    imageUrl: imageId => `/api${imagePath(imageId)}`,
    redrawImage: imageId => create(`${imagePath(imageId)}/redraw`),
    restoreSettings: imageId => write('POST', `${imagePath(imageId)}/restore`),
  };
};
