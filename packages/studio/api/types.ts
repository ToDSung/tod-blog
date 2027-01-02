export type Engine = 'basalt' | 'comfyUi';

export type EngineState =
  | { state: 'stopped' }
  | { state: 'starting'; engine: Engine }
  | { state: 'running'; engine: Engine }
  | { state: 'stopping'; engine: Engine }
  | { state: 'failed'; engine: Engine; reason: string };

/** Null means that the value cannot be read. */
export interface Resources {
  ram: { availableMib: number | null; warnBelowMib: number };
  commit: { availableMib: number | null; warnBelowMib: number };
  vram: { availableMib: number | null };
  gpu: { usagePercent: number | null; temperatureC: number | null };
}

export type Seed = { mode: 'random' } | { mode: 'fixed'; value: number };

export interface LoraMenuItem {
  /** The UI makes the id of an item that it adds. */
  id: string;
  enabled: boolean;
  fileMissing: boolean;
  lora: string;
  weight: number;
}

export interface LoraMenu {
  id: string;
  draw: {
    count: number;
    maxMultiplier: number;
    minMultiplier: number;
    scope: 'own' | 'ownAndPrevious';
  };
  items: LoraMenuItem[];
  name: string;
}

/** What the user edits in a menu. The server finds out which files exist. */
export interface LoraMenuContent {
  draw: LoraMenu['draw'];
  items: Omit<LoraMenuItem, 'fileMissing'>[];
}

export interface PromptTemplate {
  id: string;
  kind: 'system' | 'user';
  name: string;
  text: string;
}

export type PromptPreview =
  | { kind: 'expanded'; texts: string[] }
  /** `position` is the UTF-16 index of the first wrong character, as `slice` takes it. */
  | { kind: 'invalid'; message: string; position: number };

export interface ReferenceImage {
  id: string;
  fileName: string;
}

export interface ModelSet {
  id: string;
  textEncoder: string;
  vae: string;
  defaults: Pick<
    BatchSettings,
    'cfg' | 'height' | 'sampler' | 'scheduler' | 'steps' | 'width'
  >;
  name: string;
}

export type Stage = 'first' | 'second';

export interface StageSettings {
  cfg: number;
  /** Unordered: menus always apply in the order of the library. */
  menuIds: string[];
  modelSetId: string;
  sampler: string;
  scheduler: string;
  steps: number;
}

export interface SecondStageSettings extends StageSettings {
  denoise: number;
  /** When off, the other values are kept but not used. */
  enabled: boolean;
  upscale: 1 | 1.5 | 2;
}

/**
 * How the images are drawn. The defaults for new batches and the settings of one
 * prompt have the same content.
 * The first stage is always used, so its values stand next to the shared ones.
 */
export interface ImageSettings extends StageSettings {
  height: number;
  imagesPerPrompt: number;
  loraSeed: Seed;
  negativePrompt: string;
  samplingSeed: Seed;
  secondStage: SecondStageSettings;
  width: number;
}

export interface BatchSettings extends ImageSettings {
  /** Not used in the direct mode, which has no prompts to write. */
  drawAfterPrompts: boolean;
  dynamicPrompts: boolean;
  dynamicSeed: Seed;
  promptCount: number;
  promptMode: 'generate' | 'direct';
  reference: ReferenceImage | null;
  systemPrompt: string;
  userPrompt: string;
}

export type Work = 'prompts' | 'images';

/** What a waiting or stopped batch still has to do. */
export type PendingWork =
  /** `regeneratingId` names the one prompt to replace. Null means the whole list. */
  { work: 'prompts'; regeneratingId: string | null } | { work: 'images' };

export type BatchStatus =
  | { kind: 'draft' }
  | { kind: 'prompting'; regeneratingId: string | null }
  | { kind: 'review' }
  | ({ kind: 'queued' } & PendingWork)
  | { kind: 'generating'; samplingStep: number; stage: Stage }
  | ({ kind: 'paused'; since: string } & PendingWork)
  | ({ kind: 'interrupted'; reason: string } & PendingWork)
  | { kind: 'done' }
  | { kind: 'cancelled' };

export interface Prompt {
  /** The UI makes the id of a prompt that it adds. */
  id: string;
  /** Null follows the settings of the batch. */
  settings: ImageSettings | null;
  text: string;
}

/** What one submission of image generation draws. Later edits do not change it. */
export interface Round {
  /** In the order in which they are drawn. */
  groups: {
    imageCount: number;
    /** Null in the direct mode. */
    promptId: string | null;
  }[];
  /** Counts from 1 in each batch. */
  number: number;
}

export interface StageRecord {
  cfg: number;
  loras: { drawn: boolean; lora: string; weight: number }[];
  modelSetId: string;
  /** As it was when the image was drawn. */
  modelSetName: string;
  sampler: string;
  scheduler: string;
  steps: number;
}

export interface ImageRecord extends StageRecord {
  dynamicSeed: number | null;
  /** Of the first stage, as the width is. */
  height: number;
  loraSeed: number;
  negativePrompt: string;
  prompt: string;
  samplingSeed: number;
  secondStage:
    (StageRecord & Pick<SecondStageSettings, 'denoise' | 'upscale'>) | null;
  template: string;
  width: number;
}

export interface BatchImage {
  id: string;
  /** The prompt can be changed or deleted by now. Null in the direct mode. */
  promptId: string | null;
  record: ImageRecord;
  /** The `number` of the round that drew it. */
  round: number;
  /** `incomplete` means the record was written but the picture was not. */
  state: 'complete' | 'incomplete';
}

export interface Batch {
  id: string;
  /**
   * The menus of every group as they were when image generation was requested, in
   * the order of the library. Each stage uses those that its `menuIds` name.
   */
  appliedMenus: LoraMenu[] | null;
  createdAt: string;
  images: BatchImage[];
  name: string;
  prompts: Prompt[];
  /** The last one. Null until the batch draws. */
  round: Round | null;
  settings: BatchSettings;
  status: BatchStatus;
}

/** What a submission of `images` draws. `promptIds` null means every prompt. */
export type Submission =
  { work: 'prompts' } | { work: 'images'; promptIds: string[] | null };

/** What the user edits in a batch. */
export type BatchContent = Pick<Batch, 'prompts' | 'settings'>;

export interface StudioData {
  batches: Batch[];
  /** The config file tells the server to delete all batches and pictures when it ends. */
  clearsOnExit: boolean;
  engine: EngineState;
  loras: string[];
  /** In the order in which they apply. */
  menus: LoraMenu[];
  modelSets: ModelSet[];
  /** Ids of the batches that hold or wait for an engine, first in line first. */
  queue: string[];
  resources: Resources;
  /** The names that the config file lists. */
  samplers: string[];
  schedulers: string[];
  templates: PromptTemplate[];
}

export type LoadedSnapshot = StudioData & {
  /** `lost` keeps the last data until the connection is back. */
  connection: 'connected' | 'lost';
};

export type StudioSnapshot = { connection: 'connecting' } | LoadedSnapshot;
