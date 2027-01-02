import type {
  Batch,
  BatchImage,
  BatchSettings,
  BatchStatus,
  ImageRecord,
  ImageSettings,
  LoraMenu,
  LoraMenuItem,
  ModelSet,
  Prompt,
  PromptTemplate,
  Round,
  Seed,
  StageRecord,
  StageSettings,
} from '@/api/types';

import { settingsOfPrompt, statusWork } from '@/lib/batch';
import { otherFittingSet, stageDefaults } from '@/lib/modelSets';
import { stageSettings, stagesInUse } from '@/lib/stages';
import { landscapePrompt } from '@/test/fake/content';
import { drawLoras } from '@/test/fake/drawLoras';
import { parsePrompt } from '@/test/fake/dynamicPrompts';
import { seededRandom } from '@/test/fake/random';

const item = (
  lora: string,
  enabled: boolean,
  weight: number,
  fileMissing = false
): LoraMenuItem => ({ id: lora, lora, enabled, weight, fileMissing });

export const seedMenus = (): LoraMenu[] => [
  {
    id: 'menu-base',
    name: '基礎風格',
    draw: { count: 0, minMultiplier: 0.8, maxMultiplier: 1.2, scope: 'own' },
    items: [
      item('ink-wash', true, 0.8),
      item('film-grain', true, 0.35),
      item('soft-light', false, 0.5),
      item('paper-texture', false, 0.4),
    ],
  },
  {
    id: 'menu-weather',
    name: '天氣隨機',
    draw: {
      count: 2,
      minMultiplier: 0.8,
      maxMultiplier: 1.2,
      scope: 'ownAndPrevious',
    },
    items: [
      item('mist-layer', false, 0.6),
      item('rain-streak', false, 0.5),
      item('golden-hour', false, 0.7),
      item('snow-fall', false, 0.55),
      item('cloud-study', false, 0),
    ],
  },
  {
    id: 'menu-composition',
    name: '構圖輔助',
    draw: { count: 0, minMultiplier: 1, maxMultiplier: 1, scope: 'own' },
    items: [
      item('wide-vista', true, 0.45),
      item('low-horizon', false, 0.3),
      item('old-canvas', false, 0.5, true),
    ],
  },
  {
    id: 'menu-night',
    name: '夜色',
    draw: { count: 1, minMultiplier: -1, maxMultiplier: 1, scope: 'own' },
    items: [
      item('blue-hour', true, 0.6),
      item('star-field', false, 0.4),
      item('moon-glow', false, 0.5),
      item('aurora-veil', false, 0.4, true),
    ],
  },
  {
    id: 'menu-empty',
    name: '還沒整理',
    draw: { count: 0, minMultiplier: 1, maxMultiplier: 1, scope: 'own' },
    items: [],
  },
];

export const LORA_FILES = [
  'blue-hour',
  'cloud-study',
  'coast/dawn-glow',
  'film-grain',
  'forest/dawn-glow',
  'golden-hour',
  'ink-wash',
  'low-horizon',
  'mist-layer',
  'moon-glow',
  'paper-texture',
  'rain-streak',
  'river-stone',
  'snow-fall',
  'soft-light',
  'star-field',
  'wide-vista',
];

export const seedTemplates = (): PromptTemplate[] => [
  {
    id: 'template-1',
    kind: 'system',
    name: '風景描述',
    text: defaultSettings().systemPrompt,
  },
  {
    id: 'template-2',
    kind: 'system',
    name: '短句風格',
    text: '把主題改寫成一句不超過 30 字的生圖提示詞。',
  },
  {
    id: 'template-3',
    kind: 'user',
    name: '湖泊四季',
    text: '同一座湖泊在不同季節的樣子，每則一個季節。',
  },
];

export const MODEL_SETS: ModelSet[] = [
  {
    id: 'z-image',
    name: 'Z-Image',
    textEncoder: 'text-encoder-a',
    vae: 'vae-a',
    defaults: {
      width: 768,
      height: 960,
      steps: 5,
      cfg: 1,
      sampler: 'euler',
      scheduler: 'simple',
    },
  },
  {
    id: 'z-image-soft',
    name: 'Z-Image（柔和）',
    textEncoder: 'text-encoder-a',
    vae: 'vae-a',
    defaults: {
      width: 1024,
      height: 768,
      steps: 8,
      cfg: 1.5,
      sampler: 'dpmpp_2m',
      scheduler: 'normal',
    },
  },
  {
    id: 'ink-landscape',
    name: '水墨山水',
    textEncoder: 'text-encoder-b',
    vae: 'vae-a',
    defaults: {
      width: 960,
      height: 960,
      steps: 12,
      cfg: 3,
      sampler: 'res_multistep',
      scheduler: 'beta',
    },
  },
];

export const SAMPLERS = ['euler', 'dpmpp_2m', 'res_multistep'];

export const SCHEDULERS = ['simple', 'normal', 'beta'];

const defaultSecondStage = (
  modelSets: ModelSet[]
): BatchSettings['secondStage'] => {
  const other = otherFittingSet(modelSets, modelSets[0].id);
  return {
    ...stageDefaults(other ?? modelSets[0]),
    enabled: other !== undefined,
    menuIds: [],
    upscale: 2,
    denoise: 0.5,
  };
};

export const defaultSettings = (modelSets = MODEL_SETS): BatchSettings => ({
  promptMode: 'generate',
  systemPrompt:
    '你負責把使用者的主題改寫成生圖提示詞。每則描述一個風景，依序寫出主體、時間與天氣、光線、色調與筆觸，不超過 80 字。',
  userPrompt:
    '山谷與湖泊的風景，每則用不同的時間與天氣，整體保持安靜、留白多的畫面。',
  reference: null,
  promptCount: 4,
  drawAfterPrompts: false,
  dynamicPrompts: false,
  dynamicSeed: { mode: 'random' },
  menuIds: ['menu-base', 'menu-weather'],
  loraSeed: { mode: 'random' },
  modelSetId: modelSets[0].id,
  ...modelSets[0].defaults,
  secondStage: defaultSecondStage(modelSets),
  negativePrompt: '',
  samplingSeed: { mode: 'random' },
  imagesPerPrompt: 3,
});

const seedValue = (seed: Seed, random: number) =>
  seed.mode === 'fixed' ? seed.value : random;

const recordStage = (
  settings: StageSettings,
  menus: LoraMenu[],
  loraSeed: number,
  modelSets: ModelSet[]
): StageRecord => ({
  modelSetId: settings.modelSetId,
  modelSetName:
    modelSets.find(({ id }) => id === settings.modelSetId)?.name ??
    settings.modelSetId,
  steps: settings.steps,
  cfg: settings.cfg,
  sampler: settings.sampler,
  scheduler: settings.scheduler,
  loras: drawLoras(menus, loraSeed),
});

export const startRound = (
  batch: Pick<Batch, 'prompts' | 'round' | 'settings'>,
  promptIds: string[] | null = null
): Round => {
  const { prompts, round, settings } = batch;
  const drawn =
    settings.promptMode === 'direct'
      ? [null]
      : prompts
          .map(({ id }) => id)
          .filter(id => promptIds === null || promptIds.includes(id));
  return {
    number: (round?.number ?? 0) + 1,
    groups: drawn.map(promptId => ({
      promptId,
      imageCount: settingsOfPrompt(batch, promptId).imagesPerPrompt,
    })),
  };
};

/** The menus that any of the settings use, in the order of the library. */
export const menusInUse = (menus: LoraMenu[], used: ImageSettings[]) => {
  const ids = used.flatMap(settings =>
    stagesInUse(settings).flatMap(
      stage => stageSettings(settings, stage).menuIds
    )
  );
  return menus.filter(({ id }) => ids.includes(id));
};

/** `index` counts the images of the current round. */
export const fakeImage = (
  batch: Omit<Batch, 'images'>,
  index: number,
  modelSets = MODEL_SETS
): BatchImage => {
  const { appliedMenus, id, prompts, round, settings: base } = batch;
  const { groups, number } = round ?? startRound(batch);
  const places = groups.flatMap(({ imageCount, promptId }) =>
    Array.from({ length: imageCount }, (_, place) => ({ place, promptId }))
  );
  const { place, promptId } = places[index] ?? { place: 0, promptId: null };
  const settings = settingsOfPrompt(batch, promptId);
  const { samplingSeed, secondStage } = settings;
  const random = index + (number - 1) * 1000;
  const loraSeed = seedValue(settings.loraSeed, 77120 + random * 13);
  const dynamicSeed = base.dynamicPrompts
    ? seedValue(base.dynamicSeed, 5120 + random * 17)
    : null;
  const expandsHere = base.promptMode === 'direct' && dynamicSeed !== null;
  const prompt = expandsHere
    ? parsePrompt(base.userPrompt)(seededRandom(dynamicSeed))
    : (prompts.find(other => other.id === promptId)?.text ?? base.userPrompt);
  const menusOf = (stage: StageSettings) =>
    (appliedMenus ?? []).filter(menu => stage.menuIds.includes(menu.id));
  return {
    id:
      number === 1
        ? `${id}-image-${index + 1}`
        : `${id}-round-${number}-image-${index + 1}`,
    promptId,
    round: number,
    state: 'complete',
    record: {
      prompt,
      template: base.userPrompt,
      ...recordStage(settings, menusOf(settings), loraSeed, modelSets),
      secondStage: secondStage.enabled
        ? {
            ...recordStage(
              secondStage,
              menusOf(secondStage),
              loraSeed,
              modelSets
            ),
            upscale: secondStage.upscale,
            denoise: secondStage.denoise,
          }
        : null,
      negativePrompt: settings.negativePrompt,
      width: settings.width,
      height: settings.height,
      dynamicSeed,
      loraSeed,
      samplingSeed:
        samplingSeed.mode === 'fixed'
          ? samplingSeed.value + place
          : 482913 + random * 7919,
    },
  };
};

const settingsOfStage = (
  { cfg, modelSetName, sampler, scheduler, steps }: StageRecord,
  { modelSetId }: StageSettings,
  modelSets: ModelSet[]
) => ({
  modelSetId:
    modelSets.find(({ name }) => name === modelSetName)?.id ?? modelSetId,
  steps,
  cfg,
  sampler,
  scheduler,
});

/** The settings that reproduce one image. */
export const settingsOfRecord = (
  record: ImageRecord,
  settings: BatchSettings,
  modelSets: ModelSet[]
): BatchSettings => ({
  ...settings,
  ...settingsOfStage(record, settings, modelSets),
  secondStage: record.secondStage
    ? {
        ...settings.secondStage,
        ...settingsOfStage(record.secondStage, settings.secondStage, modelSets),
        enabled: true,
        upscale: record.secondStage.upscale,
        denoise: record.secondStage.denoise,
      }
    : { ...settings.secondStage, enabled: false },
  promptMode: 'direct',
  userPrompt: record.prompt,
  dynamicPrompts: false,
  negativePrompt: record.negativePrompt,
  width: record.width,
  height: record.height,
  samplingSeed: { mode: 'fixed', value: record.samplingSeed },
  loraSeed: { mode: 'fixed', value: record.loraSeed },
});

interface SeedOptions {
  images?: number;
  /** How many, or the prompts themselves. */
  prompts?: number | Prompt[];
  settings?: Partial<BatchSettings>;
}

const withSecondStage = (
  changes: Partial<BatchSettings['secondStage']> = {}
) => ({ secondStage: { ...defaultSettings().secondStage, ...changes } });

/** With the second stage off, unless the settings say otherwise. */
export const seedBatch = (
  id: string,
  name: string,
  createdAt: string,
  status: BatchStatus,
  { images = 0, prompts = 0, settings: changes }: SeedOptions = {}
): Batch => {
  const settings = {
    ...defaultSettings(),
    ...withSecondStage({ enabled: false }),
    ...changes,
  };
  const promptList =
    typeof prompts === 'number'
      ? Array.from({ length: prompts }, (_, index) => landscapePrompt(index))
      : prompts;
  const drawsImages =
    statusWork(status) === 'images' ||
    status.kind === 'done' ||
    status.kind === 'cancelled';
  const round = drawsImages
    ? startRound({ prompts: promptList, round: null, settings })
    : null;
  const drawn = (round?.groups ?? []).map(({ promptId }) =>
    settingsOfPrompt({ prompts: promptList, settings }, promptId)
  );
  const batch: Batch = {
    id,
    name,
    createdAt,
    status,
    settings,
    appliedMenus: round && menusInUse(seedMenus(), drawn),
    prompts: promptList,
    round,
    images: [],
  };
  return {
    ...batch,
    images: Array.from({ length: images }, (_, index) =>
      fakeImage(batch, index)
    ),
  };
};

export const seedBatches = (now: number): Batch[] => {
  const interrupted = seedBatch(
    'cliff-rain',
    '雨中的斷崖',
    '2026-12-28T21:15:00+08:00',
    { kind: 'interrupted', work: 'images', reason: 'ComfyUI 沒有回應' },
    { prompts: 4, images: 5 }
  );
  interrupted.images[4] = { ...interrupted.images[4], state: 'incomplete' };

  return [
    seedBatch(
      'lake-valley',
      '湖泊與山谷',
      '2026-12-31T20:10:00+08:00',
      { kind: 'draft' },
      { settings: withSecondStage({ menuIds: ['menu-composition'] }) }
    ),
    seedBatch(
      'misty-terraces',
      '霧中梯田',
      '2026-12-31T19:42:00+08:00',
      { kind: 'prompting', regeneratingId: null },
      {
        prompts: 2,
        settings: withSecondStage({ menuIds: ['menu-composition'] }),
      }
    ),
    seedBatch(
      'coast-dawn',
      '海岸晨光',
      '2026-12-31T18:30:00+08:00',
      { kind: 'review' },
      {
        prompts: 4,
        settings: {
          ...withSecondStage(),
          reference: { id: 'reference-1', fileName: 'coast-sketch.png' },
        },
      }
    ),
    seedBatch('bamboo-path', '竹林小徑', '2026-12-31T17:05:00+08:00', {
      kind: 'queued',
      work: 'prompts',
      regeneratingId: null,
    }),
    seedBatch(
      'moor-night',
      '荒原夜色',
      '2026-12-31T16:20:00+08:00',
      { kind: 'queued', work: 'images' },
      { prompts: 3, settings: { menuIds: ['menu-base', 'menu-night'] } }
    ),
    seedBatch(
      'alpine-lake',
      '高山湖泊',
      '2026-12-31T15:48:00+08:00',
      { kind: 'generating', samplingStep: 3, stage: 'first' },
      { prompts: 4, images: 5, settings: { width: 1280, height: 768 } }
    ),
    seedBatch(
      'snow-dusk',
      '雪原黃昏',
      '2026-12-30T22:40:00+08:00',
      {
        kind: 'paused',
        work: 'images',
        since: new Date(now - 55_000).toISOString(),
      },
      { prompts: 4, images: 4 }
    ),
    seedBatch(
      'river-delta',
      '河口沙洲',
      '2026-12-29T11:20:00+08:00',
      {
        kind: 'interrupted',
        work: 'prompts',
        regeneratingId: null,
        reason: '引擎已停止',
      },
      { prompts: 1 }
    ),
    interrupted,
    seedBatch(
      'autumn-road',
      '秋日林道',
      '2026-12-28T10:42:00+08:00',
      { kind: 'done' },
      {
        images: 8,
        settings: {
          promptMode: 'direct',
          imagesPerPrompt: 8,
          width: 1280,
          height: 768,
          samplingSeed: { mode: 'fixed', value: 482913 },
        },
      }
    ),
    seedBatch(
      'dune-wind',
      '沙丘與風',
      '2026-12-27T09:12:00+08:00',
      { kind: 'cancelled' },
      {
        prompts: 4,
        images: 5,
        settings: {
          ...withSecondStage({ menuIds: ['menu-base', 'menu-composition'] }),
          width: 1024,
          height: 1024,
        },
      }
    ),
  ];
};
