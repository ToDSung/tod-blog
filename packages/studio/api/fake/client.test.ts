import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { Batch, LoadedSnapshot, ModelSet } from '@/api/types';

import { createFakeClient } from '@/api/fake/client';
import { drawLoras } from '@/api/fake/drawLoras';
import {
  MODEL_SETS,
  defaultSettings,
  seedBatch,
  seedMenus,
} from '@/api/fake/seed';
import { loadedSnapshot } from '@/test/clients';

const findBatch = (client: StudioClient, id: string): Batch => {
  const batch = loadedSnapshot(client).batches.find(item => item.id === id);
  if (!batch) throw new Error(`No batch ${id}`);
  return batch;
};

const menuNames = ({ menus }: LoadedSnapshot) => menus.map(({ name }) => name);

const changeSettings = (
  client: StudioClient,
  id: string,
  changes: Partial<Batch['settings']>
) => {
  const { prompts, settings } = findBatch(client, id);
  return client.saveBatch(id, {
    prompts,
    settings: { ...settings, ...changes },
  });
};

const imageOf = (client: StudioClient, id: string) =>
  findBatch(client, id).images[0];

type Shown = (snapshot: LoadedSnapshot) => unknown;

describe('every write shows its result before it resolves', () => {
  it.each<[string, (client: StudioClient) => Promise<unknown>, Shown, unknown]>(
    [
      [
        'startEngine',
        async client => {
          await client.stopEngine();
          await vi.advanceTimersByTimeAsync(2000);
          await client.startEngine('basalt');
        },
        ({ engine }) => engine.state,
        'starting',
      ],
      [
        'stopEngine',
        client => client.stopEngine(),
        ({ engine }) => engine.state,
        'stopping',
      ],
      [
        'renameBatch',
        client => client.renameBatch('lake-valley', '新名稱'),
        ({ batches }) => batches[0].name,
        '新名稱',
      ],
      [
        'saveBatch',
        client => changeSettings(client, 'lake-valley', { steps: 9 }),
        ({ batches }) => batches[0].settings.steps,
        9,
      ],
      [
        'submitBatch',
        client => client.submitBatch('lake-valley', 'prompts'),
        ({ batches }) => batches[0].status.kind,
        'queued',
      ],
      [
        'saveTemplate',
        client =>
          client.saveTemplate({ kind: 'user', name: '湖泊四季', text: '新的' }),
        ({ templates }) =>
          templates.filter(({ name }) => name === '湖泊四季').map(t => t.text),
        ['新的'],
      ],
      [
        'createMenu',
        client => client.createMenu(),
        ({ menus }) => [menus.length, menus.at(-1)?.draw.count],
        [6, 0],
      ],
      [
        'renameMenu',
        client => client.renameMenu('menu-base', '底色'),
        snapshot => menuNames(snapshot)[0],
        '底色',
      ],
      [
        'duplicateMenu',
        client => client.duplicateMenu('menu-base'),
        snapshot => menuNames(snapshot).slice(0, 3),
        ['基礎風格', '基礎風格 複本', '天氣隨機'],
      ],
      [
        'reorderMenus',
        client =>
          client.reorderMenus([
            'menu-weather',
            'menu-base',
            'menu-composition',
            'menu-night',
            'menu-empty',
          ]),
        snapshot => menuNames(snapshot).slice(0, 2),
        ['天氣隨機', '基礎風格'],
      ],
      [
        'rescanLoras',
        client => client.rescanLoras(),
        ({ loras }) => loras.includes('aurora-veil'),
        true,
      ],
    ]
  )('%s', async (_, write, shown, expected) => {
    const client = createFakeClient();
    await write(client);
    expect(shown(loadedSnapshot(client))).toEqual(expected);
  });
});

describe('dynamic prompts', () => {
  const preview = (userPrompt: string, seed = 7) =>
    createFakeClient().previewPrompts({
      userPrompt,
      dynamicSeed: { mode: 'fixed', value: seed },
    });

  it('expands the same seed to the same five texts', async () => {
    const text = '{湖|{0::海|山}}，__weather__';
    const result = await preview(text);

    expect(result).toEqual(await preview(text));
    if (result.kind !== 'expanded') throw new Error(result.message);
    expect(new Set(result.texts).size).toBe(1);
    expect(result.texts).toHaveLength(5);
    expect(result.texts[0]).toMatch(/^[湖山]，(初雪|晨霧|細雨|陣雨)$/);
  });

  it('never picks an option with the weight 0', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, seed) => preview('{0::海|山}', seed))
    );

    for (const result of results) {
      expect(result).toMatchObject({ texts: Array(5).fill('山') });
    }
  });

  it.each([
    ['湖 {a|b', 2],
    ['湖 a}', 3],
    ['{a|__nothing__}', 3],
    ['a__b', 1],
    [`${'{'.repeat(11)}a${'}'.repeat(11)}`, 10],
  ])('points at the error in %s', async (text, position) => {
    expect(await preview(text)).toMatchObject({ kind: 'invalid', position });
  });

  it('refuse a batch with an error, but only when they are on', async () => {
    const client = createFakeClient();
    await changeSettings(client, 'lake-valley', {
      dynamicPrompts: true,
      userPrompt: '湖 {a|b',
    });

    await expect(client.submitBatch('lake-valley', 'prompts')).rejects.toThrow(
      '第 3 個字'
    );
    await changeSettings(client, 'lake-valley', { dynamicPrompts: false });
    await client.submitBatch('lake-valley', 'prompts');
  });

  it('are checked only when the prompt is expanded afterwards', async () => {
    const client = createFakeClient();
    const invalid = { dynamicPrompts: true, userPrompt: '湖 {a|b' };
    await changeSettings(client, 'lake-valley', {
      ...invalid,
      promptMode: 'direct',
    });
    await changeSettings(client, 'coast-dawn', invalid);

    await expect(client.submitBatch('lake-valley', 'images')).rejects.toThrow(
      '第 3 個字'
    );
    await expect(
      client.regeneratePrompt('coast-dawn', 'prompt-1')
    ).rejects.toThrow('第 3 個字');
    await client.submitBatch('coast-dawn', 'images');
    expect(findBatch(client, 'coast-dawn').prompts).toHaveLength(4);
  });
});

it('continues a paused batch before the batches that wait', async () => {
  const client = createFakeClient();
  await client.submitBatch('coast-dawn', 'images');

  await client.continuePausedBatch('snow-dusk');

  expect(loadedSnapshot(client).queue).toEqual(['snow-dusk', 'coast-dawn']);
  expect(findBatch(client, 'snow-dusk').status.kind).toBe('generating');
  await vi.advanceTimersByTimeAsync(5000);
  expect(findBatch(client, 'snow-dusk').status.kind).toBe('done');
  expect(findBatch(client, 'coast-dawn').status.kind).toBe('generating');
});

describe('LoRA menus', () => {
  it('disappear from the batches that hold no copy', async () => {
    const client = createFakeClient();

    await client.deleteMenu('menu-base');

    expect(findBatch(client, 'lake-valley').settings.menuIds).toEqual([
      'menu-weather',
    ]);
    expect(findBatch(client, 'alpine-lake').settings.menuIds).toHaveLength(2);
    expect(
      findBatch(client, 'alpine-lake').appliedMenus?.first.map(({ id }) => id)
    ).toEqual(['menu-base', 'menu-weather']);
  });

  it('are copied into the batch until it can be edited again', async () => {
    const client = createFakeClient();
    await client.submitBatch('coast-dawn', 'images');
    await client.renameMenu('menu-base', '底色');
    expect(findBatch(client, 'coast-dawn').appliedMenus?.first[0].name).toBe(
      '基礎風格'
    );

    await client.cancelBatch('coast-dawn');

    expect(findBatch(client, 'coast-dawn').appliedMenus).toBeNull();
  });

  it('refuse a batch when an enabled file is missing', async () => {
    const client = createFakeClient();
    const menu = loadedSnapshot(client).menus[2];
    await client.saveMenu(menu.id, {
      draw: menu.draw,
      items: menu.items.map(item => ({ ...item, enabled: true })),
    });
    await changeSettings(client, 'coast-dawn', { menuIds: [menu.id] });

    await expect(client.submitBatch('coast-dawn', 'images')).rejects.toThrow(
      'old-canvas'
    );
  });

  it('decide the LoRAs of each image', () => {
    const { images } = findBatch(createFakeClient(), 'autumn-road');
    const names = images.map(({ record }) =>
      record.loras.map(({ lora }) => lora)
    );

    for (const loras of names) {
      expect(loras.slice(0, 2)).toEqual(['ink-wash', 'film-grain']);
      expect(new Set(loras).size).toBe(4);
    }
  });

  it('draw the same LoRAs for every image of a batch with a fixed seed', async () => {
    const client = createFakeClient();
    await changeSettings(client, 'coast-dawn', {
      loraSeed: { mode: 'fixed', value: 7 },
      menuIds: ['menu-weather'],
    });
    await client.submitBatch('coast-dawn', 'images');
    await vi.advanceTimersByTimeAsync(20_000);

    const { images } = findBatch(client, 'coast-dawn');
    expect(images).toHaveLength(12);
    const [first, ...others] = images.map(({ record }) => record.loras);
    expect(first).not.toEqual([]);
    for (const loras of others) expect(loras).toEqual(first);
  });

  it('apply every candidate when they ask for more, except weight 0', () => {
    const [base, weather] = seedMenus();
    const menus = [base, { ...weather, draw: { ...weather.draw, count: 9 } }];

    const drawn = drawLoras(menus, 1).filter(lora => lora.drawn);

    expect(drawn.map(({ lora }) => lora).toSorted()).toEqual([
      'golden-hour',
      'mist-layer',
      'paper-texture',
      'rain-streak',
      'snow-fall',
      'soft-light',
    ]);
  });
});

describe('two stages', () => {
  const drawBoth = async (
    changes: Partial<Batch['settings']>,
    secondIds: string[]
  ) => {
    const client = createFakeClient();
    const { secondStage } = findBatch(client, 'coast-dawn').settings;
    await changeSettings(client, 'coast-dawn', {
      ...changes,
      secondStage: { ...secondStage, menuIds: secondIds },
    });
    await client.submitBatch('coast-dawn', 'images');
    await vi.advanceTimersByTimeAsync(5000);
    const { loras, secondStage: second } = imageOf(client, 'coast-dawn').record;
    return { first: loras, second: second!.loras };
  };

  it('draw with the same seed, each on its own', async () => {
    const { first, second } = await drawBoth({ menuIds: ['menu-weather'] }, [
      'menu-weather',
    ]);

    expect(first.filter(({ drawn }) => drawn)).toHaveLength(2);
    expect(second).toEqual(first);
  });

  it('do not take candidates from each other', async () => {
    const [, weather] = seedMenus();
    const own = weather.items.map(({ lora }) => lora);

    for (let value = 0; value < 12; value++) {
      const { second } = await drawBoth(
        { loraSeed: { mode: 'fixed', value }, menuIds: ['menu-base'] },
        ['menu-weather']
      );
      for (const { lora } of second) expect(own).toContain(lora);
    }
  });

  it('are refused outside the range, and name the second one', async () => {
    const client = createFakeClient();
    const { secondStage } = findBatch(client, 'lake-valley').settings;

    await expect(
      changeSettings(client, 'lake-valley', {
        secondStage: { ...secondStage, denoise: 0 },
      })
    ).rejects.toThrow('第二段的 denoise 要大於 0');
  });

  it('do not check the second one while it is off', async () => {
    const client = createFakeClient();
    const { secondStage } = findBatch(client, 'lake-valley').settings;
    const unused = { ...secondStage, denoise: 0, enabled: false };

    await changeSettings(client, 'lake-valley', { secondStage: unused });

    expect(findBatch(client, 'lake-valley').settings.secondStage).toEqual(
      unused
    );
  });
});

const operations: [
  string,
  Batch['status'],
  (client: StudioClient) => Promise<unknown>,
][] = [
  [
    'a submit for images',
    { kind: 'review' },
    client => client.submitBatch('mine', 'images'),
  ],
  [
    'a redraw',
    { kind: 'done' },
    client => client.redrawImage(imageOf(client, 'mine').id),
  ],
  [
    'a resume',
    { kind: 'interrupted', work: 'images', reason: '引擎已停止' },
    client => client.resumeBatch('mine'),
  ],
];

describe.each(operations)('the final size of %s', (_, status, operation) => {
  const clientWith = (width: number, enabled = true) =>
    createFakeClient({
      batches: [
        seedBatch('mine', '我的批次', '2026-12-31T00:00:00Z', status, {
          images: 1,
          prompts: 1,
          settings: {
            height: 1280,
            secondStage: { ...defaultSettings().secondStage, enabled },
            width,
          },
        }),
      ],
    });

  it('can be 2048 × 2560', async () => {
    const client = clientWith(1024);

    await operation(client);

    expect(loadedSnapshot(client).queue).toHaveLength(1);
  });

  it('is refused above that, and changes nothing', async () => {
    const client = clientWith(1040);
    const before = loadedSnapshot(client);

    await expect(operation(client)).rejects.toThrow(
      '最後的尺寸是 2080 × 2560，超過上限'
    );

    expect(loadedSnapshot(client)).toBe(before);
  });

  it('is not checked with one stage', async () => {
    const client = clientWith(1040, false);

    await operation(client);

    expect(loadedSnapshot(client).queue).toHaveLength(1);
  });
});

describe('model sets that changed in the config file', () => {
  const [PLAIN, SOFT] = MODEL_SETS;

  /** Uses the plain set in the first stage and the soft one in the second. */
  const clientWith = (
    modelSets: ModelSet[],
    status: Batch['status'],
    enabled = true
  ) =>
    createFakeClient({
      batches: [
        seedBatch('mine', '我的批次', '2026-12-31T00:00:00Z', status, {
          images: 1,
          prompts: 1,
          settings: {
            secondStage: { ...defaultSettings().secondStage, enabled },
          },
        }),
      ],
      modelSets,
    });

  describe.each(operations)('%s', (_, status, operation) => {
    it.each<[string, ModelSet[], RegExp]>([
      [
        'the first set is gone',
        [SOFT],
        /^第一段的模型組合「Z-Image」已從設定檔移除。$/i,
      ],
      [
        'the second set is gone',
        [PLAIN],
        /^第二段的模型組合「(Z-Image（柔和）|z-image-soft)」已從設定檔移除。$/,
      ],
      [
        'the stages do not fit',
        [PLAIN, { ...SOFT, vae: 'vae-b' }],
        /^第二段的模型組合「Z-Image（柔和）」不能和第一段的「Z-Image」搭配。$/,
      ],
    ])('is refused when %s', async (_problem, modelSets, reason) => {
      const client = clientWith(modelSets, status);
      const before = loadedSnapshot(client);

      await expect(operation(client)).rejects.toThrow(reason);

      expect(loadedSnapshot(client).batches).toEqual(before.batches);
      expect(loadedSnapshot(client).queue).toEqual([]);
    });

    it('does not need the second set while the switch is off', async () => {
      const client = clientWith([PLAIN], status, false);

      await operation(client);
      await vi.advanceTimersByTimeAsync(5000);

      expect(loadedSnapshot(client).batches[0].status.kind).toBe('done');
    });

    it('names no stage when there is only one', async () => {
      await expect(
        operation(clientWith([SOFT], status, false))
      ).rejects.toThrow(/^模型組合「Z-Image」已從設定檔移除。$/i);
    });
  });

  it('refuse a redraw even when the set of the batch is still there', async () => {
    const client = clientWith([{ ...PLAIN, name: '另一組' }, SOFT], {
      kind: 'done',
    });
    const { id } = imageOf(client, 'mine');

    await expect(client.redrawImage(id)).rejects.toThrow(
      '第一段的模型組合「Z-Image」已從設定檔移除。'
    );
  });

  it('do not stop a load back', async () => {
    const client = clientWith([PLAIN], { kind: 'done' });

    const { batchId } = await client.restoreSettings(
      imageOf(client, 'mine').id
    );

    expect(findBatch(client, batchId).status.kind).toBe('draft');
  });
});

describe('one image', () => {
  it('is redrawn with its own record, whatever the menus are now', async () => {
    const client = createFakeClient();
    const { id, record } = imageOf(client, 'dune-wind');
    await client.deleteMenu('menu-base');

    const redrawnId = await client.redrawImage(id);
    await vi.advanceTimersByTimeAsync(5000);

    const redrawn = findBatch(client, redrawnId);
    expect(redrawn.status.kind).toBe('done');
    expect(redrawn.images.map(image => image.record)).toEqual([record]);
  });

  it('gives its settings to a new draft, without the deleted menus', async () => {
    const client = createFakeClient();
    const { id, record } = imageOf(client, 'dune-wind');
    await client.deleteMenu('menu-weather');

    const { batchId, deletedMenuNames } = await client.restoreSettings(id);

    expect(deletedMenuNames).toEqual(['天氣隨機']);
    const { settings, status } = findBatch(client, batchId);
    expect(status.kind).toBe('draft');
    expect(settings).toMatchObject({
      promptMode: 'direct',
      userPrompt: record.prompt,
      dynamicPrompts: false,
      samplingSeed: { mode: 'fixed', value: record.samplingSeed },
      loraSeed: { mode: 'fixed', value: record.loraSeed },
      imagesPerPrompt: 3,
      width: 1024,
      menuIds: ['menu-base'],
    });
  });
});

it.each<[string, Partial<Batch['settings']>, Partial<Batch['settings']>]>([
  ['寬', { width: 264 }, { width: 272 }],
  ['高', { height: 2064 }, { height: 2048 }],
  ['steps', { steps: 101 }, { steps: 100 }],
  ['CFG', { cfg: 100.5 }, { cfg: 7.3 }],
  ['每則張數', { imagesPerPrompt: 0 }, { imagesPerPrompt: 1 }],
])('a save outside the range of %s is refused', async (label, bad, good) => {
  const client = createFakeClient();
  const before = findBatch(client, 'lake-valley').settings;

  await expect(changeSettings(client, 'lake-valley', bad)).rejects.toThrow(
    new RegExp(`^${label}`)
  );
  expect(findBatch(client, 'lake-valley').settings).toEqual(before);

  await changeSettings(client, 'lake-valley', good);
  expect(findBatch(client, 'lake-valley').settings).toMatchObject(good);
});
