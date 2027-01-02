import type {
  BatchContent,
  BatchSettings,
  Engine,
  LoraMenuContent,
  PromptPreview,
  PromptTemplate,
  ReferenceImage,
  StudioSnapshot,
  Submission,
} from '@/api/types';

/** A new batch with the settings of an earlier one. */
export interface RestoredBatch {
  batchId: string;
  /** The menus of the earlier batch that no longer exist. */
  deletedMenuNames: string[];
}

/**
 * Operations reject with an `Error` whose message can be shown to the user.
 * Every write resolves only after the snapshot shows its result. For an engine,
 * that is the state it enters first, such as `starting`.
 */
export interface StudioClient {
  getSnapshot: () => StudioSnapshot;
  subscribe: (listener: () => void) => () => void;

  readEngineOutput: () => Promise<string[]>;
  retryEngine: () => Promise<void>;
  /** Starts the engine, or switches to it when the other one is running. */
  startEngine: (engine: Engine) => Promise<void>;
  stopEngine: () => Promise<void>;

  cancelBatch: (batchId: string) => Promise<void>;
  /** Answers a long pause with 「仍要繼續」. The other answer is `stopEngine`. */
  continuePausedBatch: (batchId: string) => Promise<void>;
  /** Resolves with the id of the new batch. */
  createBatch: () => Promise<string>;
  deleteBatch: (batchId: string) => Promise<void>;
  duplicateBatch: (batchId: string) => Promise<RestoredBatch>;
  regeneratePrompt: (batchId: string, promptId: string) => Promise<void>;
  renameBatch: (batchId: string, name: string) => Promise<void>;
  resumeBatch: (batchId: string) => Promise<void>;
  /** New batches then start with the image settings of this one. */
  saveAsDefaults: (batchId: string) => Promise<void>;
  saveBatch: (batchId: string, content: BatchContent) => Promise<void>;
  submitBatch: (batchId: string, submission: Submission) => Promise<void>;

  previewPrompts: (
    settings: Pick<BatchSettings, 'dynamicSeed' | 'userPrompt'>
  ) => Promise<PromptPreview>;
  /** Replaces the template that has the same kind and name. */
  saveTemplate: (template: Omit<PromptTemplate, 'id'>) => Promise<void>;
  referenceUrl: (referenceId: string) => string;
  /** Only stores the file. The batch uses it once its settings name it. */
  uploadReference: (file: File) => Promise<ReferenceImage>;

  /** Resolves with the id of the new menu. */
  createMenu: () => Promise<string>;
  deleteMenu: (menuId: string) => Promise<void>;
  /** Resolves with the id of the copy. */
  duplicateMenu: (menuId: string) => Promise<string>;
  renameMenu: (menuId: string, name: string) => Promise<void>;
  /** Takes the id of every menu, in the new order. */
  reorderMenus: (menuIds: string[]) => Promise<void>;
  rescanLoras: () => Promise<void>;
  saveMenu: (menuId: string, content: LoraMenuContent) => Promise<void>;

  deleteImage: (imageId: string) => Promise<void>;
  imageUrl: (imageId: string) => string;
  /** Resolves with the id of the new batch. */
  redrawImage: (imageId: string) => Promise<string>;
  restoreSettings: (imageId: string) => Promise<RestoredBatch>;
}
