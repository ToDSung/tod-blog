import type { StudioClient } from '@/api/client';
import type {
  Batch,
  BatchSettings,
  BatchStatus,
  Engine,
  EngineState,
  ImageRecord,
  LoadedSnapshot,
  LoraMenu,
  LoraMenuContent,
  PendingWork,
  PromptTemplate,
  Resources,
} from '@/api/types';

import {
  engineOutput,
  landscapeBackground,
  landscapePrompt,
} from '@/api/fake/content';
import { PromptSyntaxError, parsePrompt } from '@/api/fake/dynamicPrompts';
import { seededRandom } from '@/api/fake/random';
import {
  LORA_FILES,
  MODEL_SETS,
  SAMPLERS,
  SCHEDULERS,
  defaultSettings,
  fakeImage,
  seedBatches,
  seedMenus,
  seedTemplates,
  settingsOfRecord,
} from '@/api/fake/seed';
import {
  ENGINE_FOR_WORK,
  acceptsEdits,
  completedImages,
  formatTime,
  heldEngine,
  pendingWork,
  plannedImages,
  statusWork,
} from '@/lib/batch';
import { ENGINE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { NUMBER_SETTINGS, describeProblem } from '@/lib/numbers';

const TICK_MS = 80;
const START_TICKS = 15;
const STOP_TICKS = 8;
const TICKS_PER_PROMPT = 6;

const REFERENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const PROMPT_FILES = [
  { id: 'file-1', name: 'lake-notes.txt', text: '清晨的湖泊，岸邊有倒木。' },
  { id: 'file-2', name: 'valley-notes.txt', text: '寬闊的谷地，遠處有雪峰。' },
];

const WARNING_LEVELS = {
  ram: 1280,
  commit: 2048,
};

const resourcesFor = (batches: Batch[], engine: EngineState): Resources => {
  const paused = batches.some(({ status }) => status.kind === 'paused');
  const busy = engine.state === 'running';
  return {
    ram: {
      availableMib: paused ? 1126 : busy ? 6349 : 16_384,
      warnBelowMib: WARNING_LEVELS.ram,
    },
    commit: {
      availableMib: paused ? 7066 : busy ? 15_155 : 30_720,
      warnBelowMib: WARNING_LEVELS.commit,
    },
    vram: { availableMib: busy ? 1331 : 14_336 },
    gpu: { usagePercent: busy ? 87 : 3, temperatureC: busy ? 68 : 41 },
  };
};

interface FakeClientOptions {
  batches?: Batch[];
  engine?: EngineState;
}

/**
 * Seeded batches stay in their status, outside the queue, until the user acts
 * on them. Otherwise the paused one would block every new batch.
 */
export const createFakeClient = ({
  batches: initialBatches = seedBatches(Date.now()),
  engine: initialEngine = { state: 'running', engine: 'comfyUi' },
}: FakeClientOptions = {}): StudioClient => {
  let snapshot: LoadedSnapshot = {
    connection: 'connected',
    batches: initialBatches,
    engine: initialEngine,
    loras: LORA_FILES,
    menus: seedMenus(),
    modelSets: MODEL_SETS,
    queue: [],
    resources: resourcesFor(initialBatches, initialEngine),
    samplers: SAMPLERS,
    schedulers: SCHEDULERS,
    templates: seedTemplates(),
  };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let transitionTicks = 0;
  let engineAfterStop: Engine | null = null;
  let promptTicks = 0;
  let createdCount = 0;
  const redrawnRecords = new Map<string, ImageRecord>();

  const createId = (kind: string) => {
    createdCount += 1;
    return `${kind}-new-${createdCount}`;
  };

  const update = (changes: Partial<LoadedSnapshot>) => {
    const next = { ...snapshot, ...changes };
    snapshot = {
      ...next,
      resources: resourcesFor(next.batches, next.engine),
    };
    listeners.forEach(listener => listener());
  };

  const findBatch = (batchId: string) => {
    const batch = snapshot.batches.find(({ id }) => id === batchId);
    if (!batch) throw new Error('找不到這個批次。');
    return batch;
  };

  const findMenu = (menuId: string) => {
    const menu = snapshot.menus.find(({ id }) => id === menuId);
    if (!menu) throw new Error('找不到這份選單。');
    return menu;
  };

  const findImage = (imageId: string) => {
    for (const batch of snapshot.batches) {
      const image = batch.images.find(({ id }) => id === imageId);
      if (image) return { batch, record: image.record };
    }
    throw new Error('找不到這張圖的紀錄。');
  };

  const changeMenu = (menuId: string, changes: Partial<LoraMenu>) => {
    findMenu(menuId);
    update({
      menus: snapshot.menus.map(menu =>
        menu.id === menuId ? { ...menu, ...changes } : menu
      ),
    });
  };

  const withoutDeletedMenus = (menuIds: string[]) =>
    menuIds.filter(menuId => snapshot.menus.some(({ id }) => id === menuId));

  const addBatch = (changes: Partial<Batch> = {}) => {
    const createdAt = new Date().toISOString();
    const batch: Batch = {
      id: createId('batch'),
      createdAt,
      name: formatTime(createdAt),
      settings: defaultSettings(),
      appliedMenus: null,
      prompts: [],
      images: [],
      status: { kind: 'draft' },
      ...changes,
    };
    update({ batches: [batch, ...snapshot.batches] });
    return batch.id;
  };

  const changeBatch = (
    batchId: string,
    changes: Partial<Batch>,
    queue = snapshot.queue
  ) => {
    update({
      queue,
      batches: snapshot.batches.map(batch =>
        batch.id === batchId ? { ...batch, ...changes } : batch
      ),
    });
  };

  const beginStart = (engine: Engine) => {
    transitionTicks = START_TICKS;
    update({ engine: { state: 'starting', engine } });
  };

  const beginStop = (engine: Engine, next: Engine | null) => {
    transitionTicks = STOP_TICKS;
    engineAfterStop = next;
    update({ engine: { state: 'stopping', engine } });
  };

  const work = (batch: Batch) => {
    const { id, images, prompts, settings, status } = batch;
    if (status.kind === 'queued') {
      promptTicks = 0;
      changeBatch(id, {
        status:
          status.work === 'prompts'
            ? { kind: 'prompting', regeneratingId: status.regeneratingId }
            : { kind: 'generating', samplingStep: 0 },
      });
      return;
    }
    if (status.kind === 'prompting') {
      promptTicks += 1;
      if (promptTicks < TICKS_PER_PROMPT) return;
      promptTicks = 0;
      const { regeneratingId } = status;
      const nextPrompts = regeneratingId
        ? prompts.map((prompt, index) =>
            prompt.id === regeneratingId
              ? { ...prompt, text: landscapePrompt(index + 1).text }
              : prompt
          )
        : [...prompts, landscapePrompt(prompts.length)];
      const finished =
        regeneratingId !== null || nextPrompts.length >= settings.promptCount;
      changeBatch(
        id,
        {
          prompts: nextPrompts,
          status: finished ? { kind: 'review' } : status,
        },
        finished ? snapshot.queue.slice(1) : snapshot.queue
      );
      return;
    }
    if (status.kind !== 'generating') return;
    if (status.samplingStep < settings.steps) {
      changeBatch(id, {
        status: { kind: 'generating', samplingStep: status.samplingStep + 1 },
      });
      return;
    }
    const image = fakeImage(batch, images.length);
    const nextImages = [
      ...images,
      { ...image, record: redrawnRecords.get(id) ?? image.record },
    ];
    const finished = nextImages.length >= plannedImages(batch);
    changeBatch(
      id,
      {
        images: nextImages,
        status: finished
          ? { kind: 'done' }
          : { kind: 'generating', samplingStep: 0 },
      },
      finished ? snapshot.queue.slice(1) : snapshot.queue
    );
  };

  const advance = () => {
    const batch = snapshot.batches.find(({ id }) => id === snapshot.queue[0]);
    const nextWork = batch && statusWork(batch.status);
    if (!batch || !nextWork) return;
    const needed = ENGINE_FOR_WORK[nextWork];
    const { engine } = snapshot;
    if (engine.state === 'stopped') {
      beginStart(needed);
    } else if (engine.state === 'running') {
      if (engine.engine === needed) work(batch);
      else beginStop(engine.engine, needed);
    }
  };

  const finishTransition = () => {
    const { engine } = snapshot;
    if (engine.state === 'starting') {
      update({ engine: { state: 'running', engine: engine.engine } });
    } else if (engineAfterStop) {
      beginStart(engineAfterStop);
      engineAfterStop = null;
    } else {
      update({ engine: { state: 'stopped' } });
    }
  };

  const tick = () => {
    if (transitionTicks > 0) {
      transitionTicks -= 1;
      if (transitionTicks === 0) finishTransition();
    } else {
      advance();
    }
    if (transitionTicks === 0 && snapshot.queue.length === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  const run = () => {
    timer ??= setInterval(tick, TICK_MS);
  };

  const interrupt = (engine: Engine, reason: string) => {
    update({
      queue: [],
      batches: snapshot.batches.map(batch => {
        const pending = pendingWork(batch.status);
        const affected =
          heldEngine(batch.status) === engine || batch.status.kind === 'queued';
        return affected && pending
          ? { ...batch, status: { kind: 'interrupted', reason, ...pending } }
          : batch;
      }),
    });
  };

  const rejectWhenEngineFailed = () => {
    if (snapshot.engine.state === 'failed') {
      throw new Error('引擎失敗，按下「重試」或「停止」後再送出。');
    }
  };

  const rejectMissingLoras = (loras: string[]) => {
    const missing = loras.filter(lora => !snapshot.loras.includes(lora));
    if (missing.length > 0) {
      throw new Error(`缺少 LoRA 檔案：${missing.join('、')}。`);
    }
  };

  const rejectInvalidPrompt = ({
    dynamicPrompts,
    userPrompt,
  }: BatchSettings) => {
    if (!dynamicPrompts) return;
    try {
      parsePrompt(userPrompt);
    } catch (error) {
      if (!(error instanceof PromptSyntaxError)) throw error;
      const { message, position } = error;
      throw new Error(`使用者提示詞第 ${position + 1} 個字：${message}。`);
    }
  };

  const rejectInvalidNumbers = (settings: BatchSettings) => {
    const keys = Object.keys(
      NUMBER_SETTINGS
    ) as (keyof typeof NUMBER_SETTINGS)[];
    for (const key of keys) {
      const { label, ...range } = NUMBER_SETTINGS[key];
      const problem = describeProblem(label, String(settings[key]), range);
      if (problem) throw new Error(problem);
    }
  };

  const enqueue = (
    batchId: string,
    changes: Partial<Batch>,
    pending: PendingWork,
    queue = [...snapshot.queue, batchId]
  ) => {
    rejectWhenEngineFailed();
    changeBatch(
      batchId,
      { ...changes, status: { kind: 'queued', ...pending } },
      queue
    );
    if (snapshot.queue[0] === batchId && transitionTicks === 0) advance();
    run();
  };

  const requireName = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('名稱不能是空白。');
    return trimmed;
  };

  const markMissing = (
    items: LoraMenuContent['items'],
    loras = snapshot.loras
  ): LoraMenu['items'] =>
    items.map(item => ({
      ...item,
      fileMissing: !loras.includes(item.lora),
    }));

  const rejectStatus = (status: BatchStatus, action: string): never => {
    throw new Error(
      `批次的狀態是「${STATUS_LABEL[status.kind]}」，不能${action}。`
    );
  };

  return {
    getSnapshot: () => snapshot,
    imageBackground: landscapeBackground,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    readEngineOutput: async () => engineOutput(),

    startEngine: async engine => {
      const current = snapshot.engine;
      if (current.state === 'stopped') {
        beginStart(engine);
      } else if (current.state !== 'running') {
        throw new Error(
          `${ENGINE_LABEL[current.engine]} 還沒有執行，現在不能切換引擎。`
        );
      } else if (current.engine !== engine) {
        const holder = snapshot.batches.find(
          ({ status }) => heldEngine(status) === current.engine
        );
        if (holder) {
          throw new Error(
            `「${holder.name}」正在使用 ${ENGINE_LABEL[current.engine]}，取消批次後才能切換引擎。`
          );
        }
        beginStop(current.engine, engine);
      }
      run();
    },
    stopEngine: async () => {
      const { engine } = snapshot;
      if (engine.state === 'stopped') return;
      interrupt(engine.engine, '引擎已停止');
      beginStop(engine.engine, null);
      run();
    },
    retryEngine: async () => {
      const { engine } = snapshot;
      if (engine.state !== 'failed') return;
      beginStart(engine.engine);
      run();
    },

    createBatch: async () => addBatch(),
    renameBatch: async (batchId, name) => {
      findBatch(batchId);
      changeBatch(batchId, { name });
    },
    deleteBatch: async batchId => {
      const { status } = findBatch(batchId);
      if (!acceptsEdits(status)) rejectStatus(status, '刪除');
      update({
        batches: snapshot.batches.filter(({ id }) => id !== batchId),
      });
    },
    saveBatch: async (batchId, { prompts, settings }) => {
      const { status } = findBatch(batchId);
      if (!acceptsEdits(status)) rejectStatus(status, '修改設定');
      rejectInvalidNumbers(settings);
      const menuIds = withoutDeletedMenus(settings.menuIds);
      changeBatch(batchId, { prompts, settings: { ...settings, menuIds } });
    },
    submitBatch: async (batchId, next) => {
      const { prompts, settings, status } = findBatch(batchId);
      if (!acceptsEdits(status)) rejectStatus(status, '送出');
      if (next === 'prompts' && settings.promptMode === 'direct') {
        throw new Error('「直接使用」模式不產生提示詞。');
      }
      const keepsPrompts =
        next === 'images' && settings.promptMode === 'generate';
      if (keepsPrompts && prompts.length === 0) {
        throw new Error('還沒有提示詞，先產生提示詞再開始生圖。');
      }
      if (!keepsPrompts) rejectInvalidPrompt(settings);
      if (next === 'prompts') {
        enqueue(
          batchId,
          { prompts: [] },
          { work: 'prompts', regeneratingId: null }
        );
        return;
      }
      const appliedMenus = snapshot.menus.filter(({ id }) =>
        settings.menuIds.includes(id)
      );
      rejectMissingLoras(
        appliedMenus.flatMap(({ items }) =>
          items.filter(({ enabled }) => enabled).map(({ lora }) => lora)
        )
      );
      enqueue(
        batchId,
        { appliedMenus, prompts: keepsPrompts ? prompts : [] },
        { work: 'images' }
      );
    },
    regeneratePrompt: async (batchId, promptId) => {
      const { prompts, settings, status } = findBatch(batchId);
      if (status.kind !== 'review') rejectStatus(status, '重新產生提示詞');
      if (!prompts.some(({ id }) => id === promptId)) {
        throw new Error('找不到這則提示詞。');
      }
      rejectInvalidPrompt(settings);
      enqueue(batchId, {}, { work: 'prompts', regeneratingId: promptId });
    },
    cancelBatch: async batchId => {
      const batch = findBatch(batchId);
      if (!statusWork(batch.status)) rejectStatus(batch.status, '取消');
      const queue = snapshot.queue.filter(id => id !== batchId);
      if (completedImages(batch) > 0) {
        changeBatch(batchId, { status: { kind: 'cancelled' } }, queue);
        return;
      }
      redrawnRecords.delete(batchId);
      const { prompts, settings } = batch;
      const menuIds = withoutDeletedMenus(settings.menuIds);
      changeBatch(
        batchId,
        {
          appliedMenus: null,
          images: [],
          settings: { ...settings, menuIds },
          status: { kind: prompts.length > 0 ? 'review' : 'draft' },
        },
        queue
      );
    },
    resumeBatch: async batchId => {
      const { images, status } = findBatch(batchId);
      const pending = pendingWork(status);
      if (status.kind !== 'interrupted' || !pending) {
        return rejectStatus(status, '繼續');
      }
      enqueue(
        batchId,
        { images: images.filter(image => image.state === 'complete') },
        pending
      );
    },
    continuePausedBatch: async batchId => {
      const { status } = findBatch(batchId);
      const pending = pendingWork(status);
      if (status.kind !== 'paused' || !pending) {
        return rejectStatus(status, '繼續');
      }
      enqueue(batchId, {}, pending, [batchId, ...snapshot.queue]);
    },

    saveTemplate: async template => {
      const name = requireName(template.name);
      const isSame = (other: PromptTemplate) =>
        other.kind === template.kind && other.name === name;
      const id = snapshot.templates.find(isSame)?.id ?? createId('template');
      update({
        templates: [
          ...snapshot.templates.filter(other => !isSame(other)),
          { ...template, id, name },
        ],
      });
    },
    listPromptFiles: async () =>
      PROMPT_FILES.map(({ id, name }) => ({ id, name })),
    readPromptFile: async fileId => {
      const file = PROMPT_FILES.find(({ id }) => id === fileId);
      if (!file) throw new Error('找不到這個文字檔。');
      return file.text;
    },
    previewPrompts: async ({ dynamicSeed, userPrompt }) => {
      try {
        const expand = parsePrompt(userPrompt);
        const texts = Array.from({ length: 5 }, () =>
          expand(
            seededRandom(
              dynamicSeed.mode === 'fixed'
                ? dynamicSeed.value
                : Math.floor(Math.random() * 1_000_000)
            )
          )
        );
        return { kind: 'expanded', texts };
      } catch (error) {
        if (!(error instanceof PromptSyntaxError)) throw error;
        const { message, position } = error;
        return { kind: 'invalid', message, position };
      }
    },
    uploadReference: async file => {
      if (!REFERENCE_TYPES.includes(file.type)) {
        throw new Error('參考圖只接受 PNG、JPEG 或 WebP。');
      }
      return { id: createId('reference'), fileName: file.name };
    },

    createMenu: async () => {
      const menu: LoraMenu = {
        id: createId('menu'),
        name: '新選單',
        draw: { count: 0, minMultiplier: 1, maxMultiplier: 1, scope: 'own' },
        items: [],
      };
      update({ menus: [...snapshot.menus, menu] });
      return menu.id;
    },
    renameMenu: async (menuId, name) => {
      changeMenu(menuId, { name: requireName(name) });
    },
    duplicateMenu: async menuId => {
      const original = findMenu(menuId);
      const copy = {
        ...original,
        id: createId('menu'),
        name: `${original.name} 複本`,
      };
      update({
        menus: snapshot.menus.flatMap(menu =>
          menu === original ? [menu, copy] : [menu]
        ),
      });
      return copy.id;
    },
    reorderMenus: async menuIds => {
      const menus = menuIds.map(findMenu);
      if (new Set(menus).size !== snapshot.menus.length) {
        throw new Error('選單清單已經改變，請再排序一次。');
      }
      update({ menus });
    },
    deleteMenu: async menuId => {
      findMenu(menuId);
      update({
        menus: snapshot.menus.filter(({ id }) => id !== menuId),
        batches: snapshot.batches.map(batch =>
          batch.appliedMenus
            ? batch
            : {
                ...batch,
                settings: {
                  ...batch.settings,
                  menuIds: batch.settings.menuIds.filter(id => id !== menuId),
                },
              }
        ),
      });
    },
    saveMenu: async (menuId, { draw, items }) => {
      const known = findMenu(menuId).items.map(({ lora }) => lora);
      rejectMissingLoras(
        items.map(({ lora }) => lora).filter(lora => !known.includes(lora))
      );
      changeMenu(menuId, { draw, items: markMissing(items) });
    },
    rescanLoras: async () => {
      const loras = [...new Set([...snapshot.loras, 'aurora-veil'])].toSorted();
      update({
        loras,
        menus: snapshot.menus.map(menu => ({
          ...menu,
          items: markMissing(menu.items, loras),
        })),
      });
    },

    redrawImage: async imageId => {
      const { batch, record } = findImage(imageId);
      rejectMissingLoras(record.loras.map(({ lora }) => lora));
      rejectWhenEngineFailed();
      const id = addBatch({
        appliedMenus: batch.appliedMenus,
        settings: {
          ...settingsOfRecord(record, batch.settings),
          imagesPerPrompt: 1,
        },
      });
      redrawnRecords.set(id, record);
      enqueue(id, {}, { work: 'images' });
      return id;
    },
    restoreSettings: async imageId => {
      const { batch, record } = findImage(imageId);
      const settings = settingsOfRecord(record, batch.settings);
      const menuIds = withoutDeletedMenus(settings.menuIds);
      const batchId = addBatch({ settings: { ...settings, menuIds } });
      const deletedMenuNames = (batch.appliedMenus ?? [])
        .filter(({ id }) => !menuIds.includes(id))
        .map(({ name }) => name);
      return { batchId, deletedMenuNames };
    },
  };
};
