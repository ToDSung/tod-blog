import type { StudioClient } from '@/api/client';
import type {
  Batch,
  BatchSettings,
  BatchStatus,
  Engine,
  EngineState,
  ImageRecord,
  ImageSettings,
  LoadedSnapshot,
  LoraMenu,
  LoraMenuContent,
  ModelSet,
  PendingWork,
  Prompt,
  PromptTemplate,
  Resources,
  Stage,
} from '@/api/types';

import {
  ENGINE_FOR_WORK,
  canBeDeleted,
  completedImages,
  completedInRound,
  currentSettings,
  editScope,
  formatTime,
  hasEnded,
  heldEngine,
  pendingWork,
  roundImages,
  roundTotal,
  settingsOfPrompt,
  statusWork,
} from '@/lib/batch';
import { drawSame, imageSettingsOf } from '@/lib/imageSettings';
import { ENGINE_LABEL, STAGE_LABEL, STATUS_LABEL } from '@/lib/labels';
import { fittingSets } from '@/lib/modelSets';
import { NUMBER_SETTINGS, describeProblem } from '@/lib/numbers';
import { describeOversize, stageSettings, stagesInUse } from '@/lib/stages';
import { engineOutput, landscapePrompt } from '@/test/fake/content';
import { PromptSyntaxError, parsePrompt } from '@/test/fake/dynamicPrompts';
import { seededRandom } from '@/test/fake/random';
import {
  LORA_FILES,
  MODEL_SETS,
  SAMPLERS,
  SCHEDULERS,
  defaultSettings,
  fakeImage,
  menusInUse,
  seedBatches,
  seedMenus,
  seedTemplates,
  settingsOfRecord,
  startRound,
} from '@/test/fake/seed';

const TICK_MS = 80;
const START_TICKS = 15;
const STOP_TICKS = 8;
const TICKS_PER_PROMPT = 6;

const REFERENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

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
  modelSets?: ModelSet[];
}

/**
 * Seeded batches stay in their status, outside the queue, until the user acts
 * on them. Otherwise the paused one would block every new batch.
 */
export const createFakeClient = ({
  batches: initialBatches = seedBatches(Date.now()),
  engine: initialEngine = { state: 'running', engine: 'comfyUi' },
  modelSets = MODEL_SETS,
}: FakeClientOptions = {}): StudioClient => {
  let snapshot: LoadedSnapshot = {
    connection: 'connected',
    batches: initialBatches,
    clearsOnExit: false,
    engine: initialEngine,
    loras: LORA_FILES,
    menus: seedMenus(),
    modelSets,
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
  let rememberedDefaults: ImageSettings | null = null;
  const redrawnRecords = new Map<string, ImageRecord>();
  /** By the id of the image, because the batch can change after it was drawn. */
  const drawnWith = new Map<
    string,
    { menus: LoraMenu[]; settings: ImageSettings }
  >();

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
      if (!image) continue;
      const settings = settingsOfPrompt(batch, image.promptId);
      const menus = menusInUse(batch.appliedMenus ?? [], [settings]);
      return {
        batch,
        drawn: drawnWith.get(imageId) ?? { menus, settings },
        record: image.record,
      };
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

  const filterMenuIds = <Settings extends ImageSettings>(
    settings: Settings,
    keeps: (menuId: string) => boolean
  ): Settings => ({
    ...settings,
    menuIds: settings.menuIds.filter(keeps),
    secondStage: {
      ...settings.secondStage,
      menuIds: settings.secondStage.menuIds.filter(keeps),
    },
  });

  const withoutDeletedMenus = <Settings extends ImageSettings>(
    settings: Settings
  ) =>
    filterMenuIds(settings, menuId =>
      snapshot.menus.some(({ id }) => id === menuId)
    );

  const withUsableMenus = (prompts: Prompt[]) =>
    prompts.map(prompt => ({
      ...prompt,
      settings: prompt.settings && withoutDeletedMenus(prompt.settings),
    }));

  const deletedMenuNames = (menus: LoraMenu[]) =>
    menus
      .filter(({ id }) => !snapshot.menus.some(menu => menu.id === id))
      .map(({ name }) => name);

  const addBatch = (changes: Partial<Batch> = {}) => {
    const createdAt = new Date().toISOString();
    const batch: Batch = {
      id: createId('batch'),
      createdAt,
      name: formatTime(createdAt),
      settings: defaultSettings(modelSets),
      appliedMenus: null,
      prompts: [],
      round: null,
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
    const { id, images, prompts, status } = batch;
    if (status.kind === 'queued') {
      promptTicks = 0;
      changeBatch(id, {
        status:
          status.work === 'prompts'
            ? { kind: 'prompting', regeneratingId: status.regeneratingId }
            : { kind: 'generating', samplingStep: 0, stage: 'first' },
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
        regeneratingId !== null ||
        nextPrompts.length >= batch.settings.promptCount;
      if (
        finished &&
        regeneratingId === null &&
        batch.settings.drawAfterPrompts
      ) {
        changeBatch(id, {
          prompts: nextPrompts,
          round: startRound({ ...batch, prompts: nextPrompts }),
          status: { kind: 'queued', work: 'images' },
        });
        return;
      }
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
    const settings = currentSettings(batch);
    if (status.samplingStep < stageSettings(settings, status.stage).steps) {
      changeBatch(id, {
        status: { ...status, samplingStep: status.samplingStep + 1 },
      });
      return;
    }
    if (status.stage !== stagesInUse(settings).at(-1)) {
      changeBatch(id, {
        status: { kind: 'generating', samplingStep: 0, stage: 'second' },
      });
      return;
    }
    const image = fakeImage(batch, roundImages(batch).length, modelSets);
    const nextImages = [
      ...images,
      { ...image, record: redrawnRecords.get(id) ?? image.record },
    ];
    drawnWith.set(image.id, {
      menus: menusInUse(batch.appliedMenus ?? [], [settings]),
      settings,
    });
    const finished =
      completedInRound({ ...batch, images: nextImages }) >= roundTotal(batch);
    changeBatch(
      id,
      {
        images: nextImages,
        status: finished
          ? { kind: 'done' }
          : { kind: 'generating', samplingStep: 0, stage: 'first' },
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

  /** Names the stages when there are two of them. */
  const rejectMissingLoras = (...lorasOfStages: string[][]) => {
    const problems = lorasOfStages.flatMap((loras, index) => {
      const missing = loras.filter(lora => !snapshot.loras.includes(lora));
      if (missing.length === 0) return [];
      const stage: Stage = index === 0 ? 'first' : 'second';
      const prefix = lorasOfStages.length > 1 ? STAGE_LABEL[stage] : '';
      return [`${prefix}缺少 LoRA 檔案：${missing.join('、')}`];
    });
    if (problems.length > 0) throw new Error(`${problems.join('；')}。`);
  };

  /** Takes one set per stage. A set that is gone comes as its name. */
  const rejectUnusableSets = ([first, second]: (ModelSet | string)[]) => {
    const problems = [first, second].flatMap((modelSet, index) => {
      if (typeof modelSet !== 'string') return [];
      const stage = second
        ? `${STAGE_LABEL[index === 0 ? 'first' : 'second']}的`
        : '';
      return [`${stage}模型組合「${modelSet}」已從設定檔移除`];
    });
    if (problems.length > 0) throw new Error(`${problems.join('；')}。`);
    if (typeof first === 'string' || typeof second !== 'object') return;
    if (!fittingSets(modelSets, first.id).includes(second)) {
      throw new Error(
        `第二段的模型組合「${second.name}」不能和第一段的「${first.name}」搭配。`
      );
    }
  };

  const setsInUse = (settings: ImageSettings) =>
    stagesInUse(settings).map(stage => {
      const { modelSetId } = stageSettings(settings, stage);
      return modelSets.find(({ id }) => id === modelSetId) ?? modelSetId;
    });

  const rejectOversize = (settings: ImageSettings) => {
    const problem = describeOversize(settings);
    if (problem) throw new Error(problem);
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

  const rejectInvalidNumbers = (
    values: Partial<Record<keyof typeof NUMBER_SETTINGS, number>>,
    prefix = ''
  ) => {
    const keys = Object.keys(
      NUMBER_SETTINGS
    ) as (keyof typeof NUMBER_SETTINGS)[];
    for (const key of keys.filter(name => name in values)) {
      const { label, ...range } = NUMBER_SETTINGS[key];
      const problem = describeProblem(label, String(values[key]), range);
      if (problem) throw new Error(`${prefix}${problem}`);
    }
  };

  const rejectInvalidSettings = (settings: ImageSettings) => {
    rejectInvalidNumbers(settings);
    if (settings.secondStage.enabled) {
      rejectInvalidNumbers(settings.secondStage, `${STAGE_LABEL.second}的 `);
    }
  };

  /** Names the prompt whose own settings the check refuses. */
  const checkPrompts = (
    prompts: Prompt[],
    check: (settings: ImageSettings) => void
  ) => {
    prompts.forEach(({ settings }, index) => {
      if (!settings) return;
      try {
        check(settings);
      } catch (error) {
        throw new Error(`第 ${index + 1} 則：${(error as Error).message}`);
      }
    });
  };

  const rejectUndrawable = (settings: ImageSettings) => {
    rejectUnusableSets(setsInUse(settings));
    rejectOversize(settings);
    rejectMissingLoras(
      ...stagesInUse(settings).map(stage => {
        const { menuIds } = stageSettings(settings, stage);
        return snapshot.menus
          .filter(({ id }) => menuIds.includes(id))
          .flatMap(({ items }) =>
            items.filter(({ enabled }) => enabled).map(({ lora }) => lora)
          );
      })
    );
  };

  const newSettings = (): BatchSettings => {
    const settings = defaultSettings(modelSets);
    if (!rememberedDefaults) return settings;
    return withoutDeletedMenus({ ...settings, ...rememberedDefaults });
  };

  const rememberDefaults = (settings: ImageSettings) => {
    try {
      rejectInvalidSettings(settings);
      rejectUnusableSets(setsInUse(settings));
      rejectOversize(settings);
    } catch {
      // As on the server, an unusable base does not fail the submission.
      return;
    }
    rememberedDefaults = {
      ...imageSettingsOf(settings),
      loraSeed: { mode: 'random' },
      samplingSeed: { mode: 'random' },
    };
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

  const isSameBase = (a: BatchSettings, b: BatchSettings) =>
    drawSame(a, b) &&
    a.drawAfterPrompts === b.drawAfterPrompts &&
    a.dynamicPrompts === b.dynamicPrompts &&
    a.promptCount === b.promptCount &&
    a.promptMode === b.promptMode &&
    a.reference?.id === b.reference?.id &&
    a.systemPrompt === b.systemPrompt &&
    a.userPrompt === b.userPrompt;

  const rejectStatus = (status: BatchStatus, action: string): never => {
    throw new Error(
      `批次的狀態是「${STATUS_LABEL[status.kind]}」，不能${action}。`
    );
  };

  return {
    getSnapshot: () => snapshot,
    imageUrl: imageId => `/fake/images/${imageId}`,
    referenceUrl: referenceId => `/fake/references/${referenceId}`,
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

    createBatch: async () => addBatch({ settings: newSettings() }),
    duplicateBatch: async batchId => {
      const original = findBatch(batchId);
      const { name, prompts, settings } = original;
      const keepsPrompts =
        settings.promptMode === 'generate' && prompts.length > 0;
      const copyId = addBatch({
        name: `${name} 複本`,
        prompts: keepsPrompts ? withUsableMenus(prompts) : [],
        settings: withoutDeletedMenus(settings),
        status: { kind: keepsPrompts ? 'review' : 'draft' },
      });
      return {
        batchId: copyId,
        deletedMenuNames: deletedMenuNames(original.appliedMenus ?? []),
      };
    },
    renameBatch: async (batchId, name) => {
      findBatch(batchId);
      changeBatch(batchId, { name });
    },
    deleteBatch: async batchId => {
      const { status } = findBatch(batchId);
      if (!canBeDeleted(status)) rejectStatus(status, '刪除');
      update({
        batches: snapshot.batches.filter(({ id }) => id !== batchId),
      });
    },
    saveBatch: async (batchId, { prompts, settings }) => {
      const { settings: saved, status } = findBatch(batchId);
      const scope = editScope(status, saved);
      if (scope === 'nothing') rejectStatus(status, '修改設定');
      if (scope === 'prompts' && !isSameBase(settings, saved)) {
        rejectStatus(status, '修改基座');
      }
      rejectInvalidSettings(settings);
      checkPrompts(prompts, rejectInvalidSettings);
      changeBatch(batchId, {
        prompts: withUsableMenus(prompts),
        settings: scope === 'prompts' ? saved : withoutDeletedMenus(settings),
      });
    },
    submitBatch: async (batchId, submission) => {
      const batch = findBatch(batchId);
      const { prompts, settings, status } = batch;
      const scope = editScope(status, settings);
      const draws = submission.work === 'images';
      if (scope === 'nothing' || (scope === 'prompts' && !draws)) {
        rejectStatus(status, '送出');
      }
      if (!draws && settings.promptMode === 'direct') {
        throw new Error('「直接使用」模式不產生提示詞。');
      }
      const keepsPrompts = draws && settings.promptMode === 'generate';
      const promptIds = draws ? submission.promptIds : null;
      if (promptIds && !keepsPrompts) {
        throw new Error('只有以產生的提示詞生圖時，才能選擇要畫哪幾則。');
      }
      if (promptIds?.length === 0) throw new Error('沒有選擇要畫的提示詞。');
      if (promptIds?.some(id => !prompts.some(prompt => prompt.id === id))) {
        throw new Error('選擇的提示詞不在這個批次裡。');
      }
      if (keepsPrompts && prompts.length === 0) {
        throw new Error('還沒有提示詞，先產生提示詞再開始生圖。');
      }
      if (!keepsPrompts) rejectInvalidPrompt(settings);
      if (!draws) {
        if (settings.drawAfterPrompts) rejectUndrawable(settings);
        rejectUnusableSets(setsInUse(settings));
        rejectOversize(settings);
        enqueue(
          batchId,
          {
            appliedMenus: settings.drawAfterPrompts
              ? menusInUse(snapshot.menus, [settings])
              : null,
            prompts: [],
          },
          { work: 'prompts', regeneratingId: null }
        );
        if (scope === 'everything') rememberDefaults(settings);
        return;
      }
      const round = startRound(batch, promptIds);
      const isDrawn = ({ id }: Prompt) =>
        round.groups.some(({ promptId }) => promptId === id);
      const drawn = round.groups.map(({ promptId }) =>
        settingsOfPrompt(batch, promptId)
      );
      if (drawn.includes(settings)) rejectUndrawable(settings);
      checkPrompts(
        prompts.map(prompt =>
          isDrawn(prompt) ? prompt : { ...prompt, settings: null }
        ),
        rejectUndrawable
      );
      enqueue(
        batchId,
        {
          appliedMenus: menusInUse(snapshot.menus, drawn),
          prompts: keepsPrompts ? prompts : [],
          round,
        },
        { work: 'images' }
      );
      if (scope === 'everything') rememberDefaults(settings);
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
      changeBatch(
        batchId,
        {
          appliedMenus: null,
          images: [],
          prompts: withUsableMenus(prompts),
          round: null,
          settings: withoutDeletedMenus(settings),
          status: { kind: prompts.length > 0 ? 'review' : 'draft' },
        },
        queue
      );
    },
    resumeBatch: async batchId => {
      const { images, round, settings, status } = findBatch(batchId);
      const pending = pendingWork(status);
      if (status.kind !== 'interrupted' || !pending) {
        return rejectStatus(status, '繼續');
      }
      rejectUnusableSets(setsInUse(settings));
      rejectOversize(settings);
      enqueue(
        batchId,
        {
          images: images.filter(
            image => image.state === 'complete' || image.round !== round?.number
          ),
        },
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
                prompts: batch.prompts.map(prompt => ({
                  ...prompt,
                  settings:
                    prompt.settings &&
                    filterMenuIds(prompt.settings, id => id !== menuId),
                })),
                settings: filterMenuIds(batch.settings, id => id !== menuId),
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

    deleteImage: async imageId => {
      const { batch } = findImage(imageId);
      if (!hasEnded(batch.status)) rejectStatus(batch.status, '刪除圖片');
      changeBatch(batch.id, {
        images: batch.images.filter(({ id }) => id !== imageId),
      });
    },
    redrawImage: async imageId => {
      const { batch, drawn, record } = findImage(imageId);
      const stages = record.secondStage
        ? [record, record.secondStage]
        : [record];
      rejectUnusableSets(
        stages.map(
          ({ modelSetName }) =>
            modelSets.find(({ name }) => name === modelSetName) ?? modelSetName
        )
      );
      const settings = {
        ...settingsOfRecord(
          record,
          { ...batch.settings, ...drawn.settings },
          modelSets
        ),
        imagesPerPrompt: 1,
      };
      rejectOversize(settings);
      rejectMissingLoras(
        ...stages.map(({ loras }) => loras.map(({ lora }) => lora))
      );
      rejectWhenEngineFailed();
      const id = addBatch({
        appliedMenus: drawn.menus,
        round: startRound({ prompts: [], round: null, settings }),
        settings,
      });
      redrawnRecords.set(id, record);
      enqueue(id, {}, { work: 'images' });
      return id;
    },
    restoreSettings: async imageId => {
      const { batch, drawn, record } = findImage(imageId);
      const batchId = addBatch({
        settings: withoutDeletedMenus({
          ...settingsOfRecord(
            record,
            { ...batch.settings, ...drawn.settings },
            modelSets
          ),
          loraSeed: { mode: 'random' },
          samplingSeed: { mode: 'random' },
        }),
      });
      return { batchId, deletedMenuNames: deletedMenuNames(drawn.menus) };
    },
  };
};
