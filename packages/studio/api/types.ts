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
 * How the images are drawn. The defaults for new batches have the same content.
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
  text: string;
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
  record: ImageRecord;
  /** `incomplete` means the record was written but the picture was not. */
  state: 'complete' | 'incomplete';
}

export interface Batch {
  id: string;
  /**
   * The menus as they were when image generation was requested, in order.
   * The second stage has none when it is off.
   */
  appliedMenus: Record<Stage, LoraMenu[]> | null;
  createdAt: string;
  images: BatchImage[];
  name: string;
  prompts: Prompt[];
  settings: BatchSettings;
  status: BatchStatus;
}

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
