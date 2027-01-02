import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';
import type {
  Batch,
  BatchSettings,
  ModelSet,
  SecondStageSettings,
} from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { MODEL_SETS, defaultSettings, seedBatch } from '@/test/fake/seed';
import { button, elapse, openDetails, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const CREATED_AT = '2026-12-31T00:00:00Z';
const DRAFT = '/?batch=lake-valley';
const LOCKED_DRAWN = '/?batch=dune-wind';

const [PLAIN, SOFT, INK] = MODEL_SETS;
const INK_DRY: ModelSet = {
  ...INK,
  id: 'ink-dry',
  name: '乾筆水墨',
  defaults: { ...INK.defaults, steps: 20 },
};

const dualSwitch = () => screen.getByRole('switch', { name: '雙採樣' });

const stageChoice = (name: string) => screen.getByRole('radio', { name });

const select = (name: string) => screen.getByRole('combobox', { name });

const number = (name: string) =>
  screen.getByRole<HTMLInputElement>('spinbutton', { name });

const setNumber = async (user: User, name: string, value: string) => {
  await user.tripleClick(number(name));
  await user.keyboard(value);
};

const choose = async (user: User, field: string, name: string) => {
  await user.click(select(field));
  await user.click(screen.getByRole('option', { name }));
};

const cards = () =>
  screen
    .queryAllByRole('article')
    .map(element => element.getAttribute('aria-label'));

const finalSize = () =>
  screen.getByText('最後的尺寸', { selector: 'dt' }).nextElementSibling;

const batchOf = (client: StudioClient, batchId: string) =>
  loadedSnapshot(client).batches.find(({ id }) => id === batchId)!;

const withSecond = (changes: Partial<SecondStageSettings> = {}) => ({
  ...defaultSettings().secondStage,
  ...changes,
});

/** A draft that was saved when the config file listed other model sets. */
const staleDraft = (status: Batch['status'] = { kind: 'draft' }) =>
  seedBatch('old', '舊的批次', CREATED_AT, status, {
    prompts: status.kind === 'draft' ? 0 : 1,
    settings: { secondStage: withSecond({ modelSetId: INK.id }) },
  });

describe('a new batch', () => {
  it('draws in two stages, the second one with another set that fits', async () => {
    const user = renderStudio(
      '/',
      createFakeClient({ modelSets: [PLAIN, INK, SOFT] })
    );

    await user.click(button('新批次'));

    expect(dualSwitch()).toBeChecked();
    expect(stageChoice('第一段')).toBeChecked();
    expect(select('模型組合')).toHaveTextContent(PLAIN.name);
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(SOFT.name);
    expect(number('steps')).toHaveValue(SOFT.defaults.steps);
    expect(number('denoise')).toHaveValue(0.5);
    expect(select('放大倍率')).toHaveTextContent('2 倍');
  });

  it('says why it has one stage, and can still use the same set twice', async () => {
    const user = renderStudio(
      '/',
      createFakeClient({ modelSets: [PLAIN, INK] })
    );

    await user.click(button('新批次'));

    expect(dualSwitch()).not.toBeChecked();
    expect(dualSwitch()).toHaveAccessibleDescription(
      /^沒有其他模型組合可以和「Z-Image」搭配/
    );
    await user.click(dualSwitch());
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(PLAIN.name);
  });
});

describe('the two stages', () => {
  it('have their own values, and share the others', async () => {
    const user = renderStudio(DRAFT);

    await user.click(stageChoice('第二段'));
    await setNumber(user, 'steps', '9');
    await setNumber(user, '寬', '512');
    await choose(user, 'sampler', 'res_multistep');

    await user.click(stageChoice('第一段'));
    expect(number('steps')).toHaveValue(5);
    expect(select('sampler')).toHaveTextContent('euler');
    expect(number('寬')).toHaveValue(512);
    await user.click(stageChoice('第二段'));
    expect(number('steps')).toHaveValue(9);
    expect(select('sampler')).toHaveTextContent('res_multistep');
  });

  it('apply their own menus, which can be the same', async () => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    await user.click(stageChoice('第二段'));
    expect(cards()).toEqual(['構圖輔助']);

    await user.click(button('套用「基礎風格」'));
    expect(cards()).toEqual(['基礎風格', '構圖輔助']);
    await user.click(stageChoice('第一段'));
    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
    await user.click(button('取消套用「天氣隨機」'));
    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    await user.click(button('開始生圖'));
    await elapse(5000);

    const { record } = batchOf(client, 'lake-valley').images[0];
    const names = (loras = record.loras) => loras.map(({ lora }) => lora);
    expect(names()).toEqual(['ink-wash', 'film-grain']);
    expect(names(record.secondStage?.loras)).toEqual([
      'ink-wash',
      'film-grain',
      'wide-vista',
    ]);
  });

  it('put a new menu into the stage on screen', async () => {
    const user = renderStudio(DRAFT);
    await user.click(stageChoice('第二段'));

    await user.click(button('新增選單'));
    await elapse(0);

    expect(cards()).toEqual(['構圖輔助', '新選單']);
    await user.click(stageChoice('第一段'));
    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
  });

  it('keep the second one when it is off, without using it', async () => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    await user.click(stageChoice('第二段'));
    await setNumber(user, 'steps', '9');

    await user.click(dualSwitch());
    expect(screen.queryByRole('radio', { name: '第二段' })).toBeNull();
    expect(number('steps')).toHaveValue(5);
    expect(screen.queryByText('最後的尺寸')).toBeNull();
    await user.click(dualSwitch());
    await user.click(stageChoice('第二段'));
    expect(number('steps')).toHaveValue(9);
    expect(cards()).toEqual(['構圖輔助']);

    await user.click(dualSwitch());
    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    await user.click(button('開始生圖'));
    await elapse(5000);
    const { images, settings } = batchOf(client, 'lake-valley');
    expect(images[0].record.secondStage).toBeNull();
    expect(settings.secondStage).toMatchObject({ enabled: false, steps: 9 });
  });

  it('show the size of the picture that is kept', async () => {
    const user = renderStudio(DRAFT);
    expect(finalSize()).toHaveTextContent('1536 × 1920');

    await setNumber(user, '寬', '512');
    expect(finalSize()).toHaveTextContent('1024 × 1920');
    await user.click(stageChoice('第二段'));
    await choose(user, '放大倍率', '1.5 倍');
    expect(finalSize()).toHaveTextContent('768 × 1440');
  });

  it('say why the final size is too large, until it is lowered', async () => {
    const user = renderStudio(DRAFT);
    const reason = () => screen.queryByText(/^最後的尺寸是 2080 × 2560/);
    await setNumber(user, '寬', '1040');
    expect(screen.queryByText(/超過上限/)).toBeNull();

    await setNumber(user, '高', '1280');
    expect(reason()).toBeVisible();
    await user.click(stageChoice('第二段'));
    expect(reason()).toBeVisible();

    await choose(user, '放大倍率', '1.5 倍');
    expect(reason()).toBeNull();
    expect(number('寬')).toHaveValue(1040);
  });

  it('say in which one the negative prompt has no effect', async () => {
    const user = renderStudio(DRAFT);
    const negative = screen.getByRole('textbox', { name: '負面提示詞' });
    expect(negative).toHaveAccessibleDescription(
      '第一段的 CFG 是 1，負面提示詞只在第二段有作用。'
    );

    await user.click(stageChoice('第二段'));
    await setNumber(user, 'CFG', '1');
    expect(negative).toHaveAccessibleDescription(
      '兩段的 CFG 都是 1，負面提示詞沒有作用。'
    );

    await user.click(stageChoice('第一段'));
    await setNumber(user, 'CFG', '2');
    expect(negative).toHaveAccessibleDescription(
      '第二段的 CFG 是 1，負面提示詞只在第一段有作用。'
    );
    await user.click(stageChoice('第二段'));
    await setNumber(user, 'CFG', '2');
    expect(negative).toHaveAccessibleDescription('');
  });
});

describe('a final size above the limit', () => {
  const clientWith = (status: Batch['status']) => {
    const client = createFakeClient({
      batches: [
        seedBatch('mine', '我的批次', CREATED_AT, status, {
          prompts: 1,
          settings: { height: 1280, secondStage: withSecond(), width: 1040 },
        }),
      ],
    });
    return { ...client, submitBatch: vi.fn(client.submitBatch) };
  };
  const refusal = () =>
    screen.queryByText(/^沒有送出：最後的尺寸是 2080 × 2560/);

  it.each(['由 Qwen4 產生', '直接使用'])(
    'stops a submit from the settings: %s',
    async mode => {
      const client = clientWith({ kind: 'review' });
      const user = renderStudio('/?batch=mine&step=settings', client);
      await user.click(screen.getByRole('radio', { name: mode }));

      await user.click(
        button(mode === '直接使用' ? '開始生圖' : '重新產生整批')
      );
      await elapse(0);

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(refusal()).toBeVisible();
      expect(client.submitBatch).not.toHaveBeenCalled();

      await setNumber(user, '寬', '1024');
      expect(refusal()).toBeNull();
    }
  );

  it('stops a submit from the confirm step', async () => {
    const client = clientWith({ kind: 'review' });
    const user = renderStudio('/?batch=mine&step=confirm', client);

    await user.click(button('確認並開始生圖'));
    await elapse(0);

    expect(refusal()).toBeVisible();
    expect(client.submitBatch).not.toHaveBeenCalled();
  });

  it('is not explained in a locked batch', () => {
    renderStudio('/?batch=mine&step=settings', clientWith({ kind: 'done' }));

    expect(finalSize()).toHaveTextContent('2080 × 2560');
    expect(screen.queryByText(/超過上限/)).toBeNull();
  });
});

it.each<[string, string, boolean]>([
  ['is unknown', 'third', true],
  ['is second while the switch is off', 'second', false],
])('shows the first stage when the one in the URL %s', (_, stage, enabled) => {
  const batch = seedBatch(
    'mine',
    '我的批次',
    CREATED_AT,
    { kind: 'draft' },
    { settings: { secondStage: withSecond({ enabled, steps: 9 }) } }
  );
  renderStudio(
    `/?batch=mine&stage=${stage}`,
    createFakeClient({ batches: [batch] })
  );

  expect(number('steps')).toHaveValue(5);
  expect(cards()).toEqual(['基礎風格', '天氣隨機']);
});

it('sends both stages again after a failed save', async () => {
  const client = createFakeClient();
  const sent: BatchSettings[] = [];
  const user = renderStudio(DRAFT, {
    ...client,
    saveBatch: async (batchId, content) => {
      sent.push(content.settings);
      if (sent.length === 1) throw new Error('磁碟已滿');
      await client.saveBatch(batchId, content);
    },
  });
  await setNumber(user, 'steps', '6');
  await user.click(stageChoice('第二段'));
  await setNumber(user, 'steps', '9');
  await elapse(1000);
  expect(screen.getByText('沒有儲存：磁碟已滿')).toBeVisible();

  await user.click(button('再試一次'));
  await elapse(0);

  expect(sent).toHaveLength(2);
  expect(batchOf(client, 'lake-valley').settings).toMatchObject({
    steps: 6,
    secondStage: { steps: 9 },
  });
});

it('says that the picture is enlarged only when it is', async () => {
  const user = renderStudio(DRAFT);
  expect(dualSwitch()).toHaveAccessibleDescription(/放大/);

  await user.click(stageChoice('第二段'));
  await choose(user, '放大倍率', '1 倍');

  expect(dualSwitch()).toHaveAccessibleDescription(/^(?!.*放大).*第二段重繪/);
});

describe('an invalid number', () => {
  it('in the stage that is not shown neither counts nor stops a submit', async () => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    // Equal values, so that only the change of stage can drop the text.
    await setNumber(user, 'steps', '8');
    await user.click(stageChoice('第二段'));
    await setNumber(user, 'steps', '150');
    await user.click(stageChoice('第一段'));
    expect(number('steps')).toHaveValue(8);

    await user.click(button('產生提示詞'));
    await elapse(0);

    const { settings, status } = batchOf(client, 'lake-valley');
    expect(status.kind).not.toBe('draft');
    expect(settings.secondStage.steps).toBe(8);
    expect(settings.steps).toBe(8);
  });

  it.each(['0', '1.5', '-0.5'])('can be the denoise: %s', async text => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    await user.click(stageChoice('第二段'));

    await setNumber(user, 'denoise', text);
    await user.click(button('產生提示詞'));
    await elapse(0);

    expect(
      screen.getByText('沒有送出：denoise 要大於 0，最多 1。')
    ).toBeVisible();
    await setNumber(user, 'denoise', '0.005');
    await user.click(button('產生提示詞'));
    await elapse(0);
    expect(batchOf(client, 'lake-valley').settings.secondStage.denoise).toBe(
      0.005
    );
  });

  it('of the size stays when the second stage gets another set', async () => {
    const user = renderStudio(DRAFT);
    await user.click(stageChoice('第二段'));
    await setNumber(user, '寬', '300');

    await choose(user, '模型組合', PLAIN.name);

    expect(number('寬')).toHaveValue(300);
    expect(number('寬')).toBeInvalid();
  });
});

describe('the model set', () => {
  it('of the second stage must fit, and brings its defaults without the size', async () => {
    const user = renderStudio(DRAFT);
    await user.click(stageChoice('第二段'));

    await user.click(select('模型組合'));
    expect(
      screen.getAllByRole('option').map(({ textContent }) => textContent)
    ).toEqual([PLAIN.name, SOFT.name]);
    await user.click(screen.getByRole('option', { name: PLAIN.name }));

    expect(
      screen.getByText(
        '已套用「Z-Image」的預設值：steps 8 改為 5、CFG 1.5 改為 1、sampler dpmpp_2m 改為 euler、scheduler normal 改為 simple。'
      )
    ).toBeVisible();
    expect(number('steps')).toHaveValue(5);
    expect(number('寬')).toHaveValue(768);
    await user.click(stageChoice('第一段'));
    expect(screen.queryByText(/^已套用/)).toBeNull();
  });

  it('of the first stage moves the second one to a set that fits', async () => {
    const user = renderStudio(
      DRAFT,
      createFakeClient({ modelSets: [...MODEL_SETS, INK_DRY] })
    );

    await choose(user, '模型組合', INK.name);

    expect(
      screen.getByText(
        /第二段的「Z-Image（柔和）」不能和第一段的「水墨山水」搭配，所以改用「乾筆水墨」。已套用「乾筆水墨」的預設值：steps 8 改為 20/
      )
    ).toBeVisible();
    expect(dualSwitch()).toBeChecked();
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(INK_DRY.name);
    expect(number('steps')).toHaveValue(20);
    expect(cards()).toEqual(['構圖輔助']);
  });

  it('of the first stage turns the second one off when no other set fits', async () => {
    const user = renderStudio(DRAFT);

    await choose(user, '模型組合', INK.name);

    expect(screen.getByText(/所以已關閉雙採樣。$/)).toBeVisible();
    expect(dualSwitch()).not.toBeChecked();
    expect(select('模型組合')).toHaveFocus();

    await user.click(dualSwitch());
    expect(screen.queryByText(/所以已關閉雙採樣。$/)).toBeNull();
    expect(
      screen.getByText(/所以改用「水墨山水」。已套用「水墨山水」的預設值/)
    ).toBeVisible();
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(INK.name);
  });

  it('leaves one note, about the last change', async () => {
    const user = renderStudio(DRAFT);
    await choose(user, '模型組合', INK.name);
    await user.click(dualSwitch());

    await choose(user, '模型組合', PLAIN.name);

    expect(screen.getByText(/所以改用「Z-Image（柔和）」/)).toBeVisible();
    expect(screen.queryByText(/所以改用「水墨山水」/)).toBeNull();
  });

  it('leaves no note once the user turns the second stage off', async () => {
    const user = renderStudio(DRAFT);
    await choose(user, '模型組合', INK.name);
    await user.click(dualSwitch());

    await user.click(dualSwitch());

    expect(dualSwitch()).not.toBeChecked();
    expect(screen.queryByText(/已關閉雙採樣|所以改用|已套用/)).toBeNull();
  });

  it('of the first stage leaves a second one that still fits', async () => {
    const user = renderStudio(DRAFT);

    await choose(user, '模型組合', SOFT.name);

    expect(screen.queryByText(/不能和第一段/)).toBeNull();
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(SOFT.name);
  });
});

describe('sets that stopped fitting', () => {
  it.each([
    [[PLAIN, INK, SOFT], SOFT.id, true, /所以改用「Z-Image（柔和）」/],
    [[PLAIN, INK], INK.id, false, /所以已關閉雙採樣/],
  ])(
    'are repaired in an old draft: %#',
    async (modelSets, modelSetId, enabled, note) => {
      const client = createFakeClient({ batches: [staleDraft()], modelSets });
      renderStudio('/', client);
      await elapse(1000);

      expect(screen.getByText('「舊的批次」的雙採樣設定已改變')).toBeVisible();
      expect(screen.getByText(note)).toBeVisible();
      expect(batchOf(client, 'old').settings.secondStage).toMatchObject({
        enabled,
        modelSetId,
      });
    }
  );

  it('are repaired before the prompts are confirmed', async () => {
    const client = createFakeClient({
      batches: [staleDraft({ kind: 'review' })],
    });
    const user = renderStudio('/', client);

    await user.click(button('確認並開始生圖'));
    await elapse(0);

    expect(batchOf(client, 'old').status.kind).not.toBe('review');
  });

  it.each([
    ['does not fit', MODEL_SETS, PLAIN.name, INK.name],
    ['is gone from the second stage', [PLAIN, SOFT], PLAIN.name, INK.id],
    ['is gone from the first stage', [SOFT, INK], PLAIN.id, INK.name],
  ])(
    'are shown and left alone in a batch that cannot change: one that %s',
    async (_, modelSets, first, second) => {
      const batch = staleDraft({ kind: 'done' });
      const client = createFakeClient({ batches: [batch], modelSets });
      const saveBatch = vi.spyOn(client, 'saveBatch');
      const user = renderStudio('/?batch=old&step=settings', client);
      await elapse(1000);

      expect(screen.queryByText(/雙採樣設定已改變/)).toBeNull();
      expect(dualSwitch()).toBeChecked();
      expect(select('模型組合').textContent).toBe(first);
      await user.click(stageChoice('第二段'));
      expect(select('模型組合').textContent).toBe(second);
      await elapse(1000);
      expect(saveBatch).not.toHaveBeenCalled();
      expect(batchOf(client, 'old')).toEqual(batch);
    }
  );

  it.each([
    ['does not fit', [PLAIN, { ...SOFT, vae: 'vae-b' }]],
    ['is gone', [PLAIN]],
  ])('are repaired after a load back: one that %s', async (_, modelSets) => {
    const batch = seedBatch(
      'drawn',
      '畫好的批次',
      CREATED_AT,
      { kind: 'done' },
      { images: 1, prompts: 1, settings: { secondStage: withSecond() } }
    );
    const user = renderStudio(
      '/',
      createFakeClient({
        batches: [batch],
        modelSets,
      })
    );

    openDetails();
    await user.click(button('載回設定'));
    await elapse(1000);

    expect(screen.getByText(/的雙採樣設定已改變$/)).toBeVisible();
    expect(dualSwitch()).not.toBeChecked();
  });

  it.each([
    ['images', '繼續批次', '沒有繼續'],
    ['confirm', '繼續批次', '沒有繼續'],
    ['images', '重畫', '沒有重畫第 1 張'],
  ])(
    'show the refusal beside the button in the step %s',
    async (step, name, attempt) => {
      const status: Batch['status'] =
        name === '重畫'
          ? { kind: 'done' }
          : { kind: 'interrupted', work: 'images', reason: '引擎已停止' };
      const batch = seedBatch('old', '舊的批次', CREATED_AT, status, {
        images: 1,
        prompts: 1,
        settings: { secondStage: withSecond() },
      });
      const user = renderStudio(
        `/?batch=old&step=${step}`,
        createFakeClient({ batches: [batch], modelSets: [PLAIN] })
      );

      if (name === '重畫') openDetails();
      await user.click(button(name));
      await elapse(10_000);

      const message = within(screen.getByRole('main')).getByText(
        new RegExp(`^${attempt}：第二段的模型組合「.+」已從設定檔移除。$`)
      );
      expect(message).toBeVisible();
      expect(
        message.closest('[role="status"], [role="alert"]')?.parentElement
      ).toContainElement(button(name));
      expect(button(name)).toBeEnabled();
    }
  );
});

describe('the menu library', () => {
  it('opens on the stage of the card, and leads back to it', async () => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    await user.click(stageChoice('第二段'));

    await user.click(screen.getByRole('link', { name: '編輯「構圖輔助」' }));
    expect(stageChoice('第二段')).toBeChecked();
    const night = () => screen.getByRole('switch', { name: '套用「夜色」' });
    const weather = () =>
      screen.getByRole('switch', { name: '套用「天氣隨機」' });
    expect(weather()).not.toBeChecked();
    await user.click(night());
    await user.click(stageChoice('第一段'));
    expect(weather()).toBeChecked();
    expect(night()).not.toBeChecked();

    await user.click(stageChoice('第二段'));
    await user.click(screen.getByRole('button', { name: /^基礎風格\s*開啟/ }));
    await user.click(screen.getByRole('link', { name: '回到「湖泊與山谷」' }));
    expect(stageChoice('第二段')).toBeChecked();
    expect(cards()).toEqual(['構圖輔助', '夜色']);
  });

  it('keeps the stage when the user changes the screen or the step', async () => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');
    await user.click(stageChoice('第二段'));

    await user.click(screen.getByRole('link', { name: 'LoRA 選單庫' }));
    expect(stageChoice('第二段')).toBeChecked();
    await user.click(screen.getByRole('link', { name: '批次' }));
    await user.click(button('提示詞與設定'));
    await user.click(button('基座'));

    expect(stageChoice('第二段')).toBeChecked();
  });

  it('counts the candidates of the stage', async () => {
    const user = renderStudio('/loras?batch=lake-valley&menu=menu-weather');
    expect(
      screen.getByText(/前面的選單只計算「湖泊與山谷」第一段套用的/)
    ).toHaveTextContent('從 6 個候選');

    await user.click(stageChoice('第二段'));
    await user.click(screen.getByRole('switch', { name: '套用「天氣隨機」' }));

    expect(
      screen.getByText(/前面的選單只計算「湖泊與山谷」第二段套用的/)
    ).toHaveTextContent('從 4 個候選');
  });

  it('offers no stage when the batch has only one', async () => {
    const user = renderStudio(DRAFT);
    await user.click(stageChoice('第二段'));
    await user.click(dualSwitch());

    await user.click(screen.getByRole('link', { name: 'LoRA 選單庫' }));

    expect(screen.queryByRole('radio', { name: '第二段' })).toBeNull();
    expect(
      screen.getByRole('switch', { name: '套用「天氣隨機」' })
    ).toBeChecked();
  });

  it('offers no stage when a locked batch leaves no switch', () => {
    renderStudio('/loras?batch=misty-terraces&stage=second');

    expect(screen.queryByRole('radio', { name: '第二段' })).toBeNull();
  });

  it('names a batch that uses a menu only in its second stage', async () => {
    const client = createFakeClient();
    const user = renderStudio(
      '/loras?batch=lake-valley&menu=menu-composition',
      client
    );

    await user.click(button('刪除'));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('「湖泊與山谷」');
    await user.click(within(dialog).getByRole('button', { name: '刪除' }));
    await elapse(0);

    expect(batchOf(client, 'lake-valley').settings.secondStage.menuIds).toEqual(
      []
    );
  });
});

describe('a locked batch', () => {
  it('shows its second stage disabled', async () => {
    const user = renderStudio(`${LOCKED_DRAWN}&step=settings`);

    await user.click(stageChoice('第二段'));

    expect(dualSwitch()).toBeDisabled();
    for (const name of ['模型組合', 'sampler', 'scheduler', '放大倍率']) {
      expect(select(name)).toBeDisabled();
    }
    for (const name of ['steps', 'CFG', 'denoise', '寬']) {
      expect(number(name)).toBeDisabled();
    }
    expect(cards()).toEqual(['基礎風格', '構圖輔助']);
  });
});

describe('generating', () => {
  it('shows the stage of the current picture, and counts pictures', async () => {
    const batch = (status: Batch['status']) =>
      seedBatch('mine', '我的批次', CREATED_AT, status, {
        images: 1,
        prompts: 1,
        settings: {
          imagesPerPrompt: 2,
          secondStage: withSecond({ steps: 15 }),
        },
      });
    renderStudio(
      '/',
      createFakeClient({
        batches: [
          batch({ kind: 'generating', samplingStep: 3, stage: 'second' }),
        ],
      })
    );

    expect(screen.getByText('目前這張圖：第二段取樣 3 / 15')).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: '目前這張圖的取樣進度' })
    ).toHaveAttribute('aria-valuenow', '20');
    expect(
      screen.getByText('已完成 1 張，共 2 張。正在畫第 2 張。')
    ).toBeVisible();
    // One picture, and 5 + 3 of the 5 + 15 steps of the other one.
    expect(
      screen.getByRole('progressbar', { name: '批次進度' })
    ).toHaveAttribute('aria-valuenow', '70');
  });

  it('runs both stages of a picture, and never goes back', async () => {
    const client = createFakeClient();
    await client.submitBatch('coast-dawn', { work: 'images', promptIds: null });
    renderStudio('/?batch=coast-dawn', client);
    const seen: string[] = [];
    const progress: number[] = [];

    while (batchOf(client, 'coast-dawn').images.length === 0) {
      const stage = /第[一二]段/.exec(
        screen.queryByText(/^目前這張圖/)?.textContent ?? ''
      );
      if (stage && seen.at(-1) !== stage[0]) seen.push(stage[0]);
      progress.push(
        Number(
          screen
            .getByRole('progressbar', { name: '批次進度' })
            .getAttribute('aria-valuenow')
        )
      );
      await elapse(80);
    }

    expect(seen).toEqual(['第一段', '第二段']);
    expect(progress).toEqual(progress.toSorted((a, b) => a - b));
  });
});

describe('a record with two stages', () => {
  const group = (name: string) => screen.getByRole('group', { name });
  const valueOf = (name: string, term: string) =>
    within(group(name)).getByText(term, { selector: 'dt' }).nextElementSibling;
  const lorasOf = (name: string) =>
    within(group(name))
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent);

  it('shows what each stage used', () => {
    renderStudio(LOCKED_DRAWN);
    openDetails();

    for (const [stage, term, value] of [
      ['第一段', '模型組合', PLAIN.name],
      ['第一段', '尺寸', '1024 × 1024'],
      ['第一段', 'steps', '5'],
      ['第二段', '模型組合', SOFT.name],
      ['第二段', '最後的尺寸', '2048 × 2048'],
      ['第二段', 'steps', '8'],
      ['第二段', 'CFG', '1.5'],
      ['第二段', '放大倍率', '2 倍'],
      ['第二段', 'denoise', '0.5'],
      ['兩段共用', '取樣的 seed', '482913'],
    ]) {
      expect(valueOf(stage, term)?.textContent).toBe(value);
    }
    expect(lorasOf('第一段')).toHaveLength(4);
    expect(lorasOf('第二段')).toEqual([
      'ink-wash 0.8',
      'film-grain 0.35',
      'wide-vista 0.45',
    ]);
  });

  /** The second stage differs from every default. */
  const drawnClient = () =>
    createFakeClient({
      batches: [
        seedBatch(
          'drawn',
          '畫好的批次',
          CREATED_AT,
          { kind: 'done' },
          {
            images: 2,
            prompts: 1,
            settings: {
              imagesPerPrompt: 2,
              secondStage: withSecond({
                modelSetId: PLAIN.id,
                menuIds: ['menu-weather', 'menu-night'],
                steps: 11,
                cfg: 2.5,
                sampler: 'res_multistep',
                scheduler: 'beta',
                upscale: 1.5,
                denoise: 0.35,
              }),
            },
          }
        ),
      ],
    });

  it('gives both stages to the draft that loads it', async () => {
    const drawn = batchOf(drawnClient(), 'drawn');
    const [image] = drawn.images;
    const record = {
      ...image.record,
      secondStage: { ...image.record.secondStage!, steps: 13 },
    };
    const client = createFakeClient({
      batches: [{ ...drawn, images: [{ ...image, record }] }],
    });
    const user = renderStudio('/', client);

    openDetails();
    await user.click(button('載回設定'));
    await elapse(1000);

    expect(dualSwitch()).toBeChecked();
    expect(number('steps')).toHaveValue(5);
    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
    await user.click(stageChoice('第二段'));
    expect(select('模型組合')).toHaveTextContent(PLAIN.name);
    expect(
      ['steps', 'CFG', 'denoise'].map(name => number(name).valueAsNumber)
    ).toEqual([13, 2.5, 0.35]);
    expect(select('sampler')).toHaveTextContent('res_multistep');
    expect(select('scheduler')).toHaveTextContent('beta');
    expect(select('放大倍率')).toHaveTextContent('1.5 倍');
    expect(cards()).toEqual(['天氣隨機', '夜色']);
  });

  it('names the deleted menus of either stage once', async () => {
    const client = drawnClient();
    await client.deleteMenu('menu-weather');
    await client.deleteMenu('menu-night');
    const user = renderStudio('/', client);

    openDetails();
    await user.click(button('載回設定'));
    await elapse(1000);

    expect(
      screen.getByText(/少了已刪除的選單：「天氣隨機」「夜色」$/)
    ).toBeVisible();
    await user.click(stageChoice('第二段'));
    expect(cards()).toEqual([]);
  });

  it('is drawn again with the same two stages', async () => {
    const client = drawnClient();
    await client.deleteMenu('menu-night');
    const before = batchOf(client, 'drawn').images[1].record;
    const user = renderStudio('/', client);

    await user.click(button('第 2 張'));
    await user.click(button('重畫'));
    await elapse(5000);

    const [redrawn] = loadedSnapshot(client).batches;
    expect(redrawn.id).not.toBe('drawn');
    expect(redrawn.images.map(({ record }) => record)).toEqual([before]);
    expect(redrawn.settings.secondStage).toMatchObject({
      enabled: true,
      steps: 11,
    });
  });

  it('turns the switch off for a picture that had one stage', async () => {
    const user = renderStudio('/?batch=autumn-road');
    expect(screen.queryByRole('group', { name: '第一段' })).toBeNull();

    openDetails();
    await user.click(button('載回設定'));
    await elapse(1000);

    expect(dualSwitch()).not.toBeChecked();
  });
});

it('names the stage whose LoRA file is missing', async () => {
  const client = createFakeClient();
  const user = renderStudio(DRAFT, client);
  await user.click(screen.getByRole('radio', { name: '直接使用' }));
  await user.click(stageChoice('第二段'));
  await user.click(screen.getByRole('button', { name: /^old-canvas 0\.5/ }));

  await user.click(button('開始生圖'));
  await elapse(0);
  expect(
    screen.getByText('沒有送出：第二段缺少 LoRA 檔案：old-canvas。')
  ).toBeVisible();

  await user.click(dualSwitch());
  await user.click(button('開始生圖'));
  await elapse(0);
  expect(batchOf(client, 'lake-valley').status.kind).not.toBe('draft');
});
