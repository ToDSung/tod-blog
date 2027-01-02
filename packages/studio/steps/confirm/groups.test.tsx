import { act, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { Batch, ImageSettings, Prompt } from '@/api/types';

import { imageSettingsOf } from '@/lib/imageSettings';
import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { landscapePrompt } from '@/test/fake/content';
import { MODEL_SETS, defaultSettings, seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const ownSettings = (changes: Partial<ImageSettings> = {}): ImageSettings => {
  const { secondStage, ...rest } = imageSettingsOf(defaultSettings());
  return {
    ...rest,
    secondStage: { ...secondStage, enabled: false },
    ...changes,
  };
};

const promptWith = (
  index: number,
  changes?: Partial<ImageSettings>
): Prompt => ({
  ...landscapePrompt(index),
  settings: changes ? ownSettings(changes) : null,
});

const clientWith = (
  prompts: Prompt[],
  status: Batch['status'] = { kind: 'review' },
  modelSets = MODEL_SETS
) =>
  createFakeClient({
    modelSets,
    batches: [
      seedBatch('mine', '我的批次', '2026-12-31T00:00:00Z', status, {
        prompts,
      }),
    ],
  });

const batchOf = (client: StudioClient) =>
  loadedSnapshot(client).batches.find(({ id }) => id === 'mine')!;

const ownOf = (client: StudioClient, index: number) =>
  batchOf(client).prompts[index].settings;

const radio = (name: string) => screen.getByRole('radio', { name });
const number = (name: string) => screen.getByRole('spinbutton', { name });
const group = (place: number, state = /./) =>
  screen.getByRole('button', {
    name: new RegExp(`^第 ${place} 組：${state.source}`),
  });
const field = (place: number) =>
  screen.getByRole('textbox', { name: `第 ${place} 則提示詞` });

const setNumber = async (user: User, name: string, value: string) => {
  await user.tripleClick(number(name));
  await user.keyboard(value);
};

const answer = async (user: User, name: string) => {
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name })
  );
  await elapse(0);
};

describe('the settings of a prompt', () => {
  it('are a locked view of the base until the user chooses its own', async () => {
    const client = clientWith([promptWith(0), promptWith(1)]);
    const user = renderStudio('/', client);
    await user.click(group(2));

    expect(
      screen.getByRole('heading', { name: '第 2 組的設定' })
    ).toBeVisible();
    expect(radio('跟隨基座')).toBeChecked();
    expect(number('steps')).toBeDisabled();
    expect(screen.queryByRole('button', { name: '新增選單' })).toBeNull();
    expect(
      screen.getByText(/^目前顯示基座的內容。要修改時，選擇「這一組獨立設定」/)
    ).toBeVisible();

    await user.click(radio('這一組獨立設定'));
    await setNumber(user, 'steps', '9');
    await elapse(1000);

    expect(ownOf(client, 1)?.steps).toBe(9);
    expect(ownOf(client, 0)).toBeNull();
    expect(batchOf(client).settings.steps).toBe(5);
    expect(group(2, /獨立設定/)).toBeVisible();
  });

  it('keep the base as it was, while the others follow it', async () => {
    const user = renderStudio('/', clientWith([promptWith(0), promptWith(1)]));
    await user.click(radio('這一組獨立設定'));

    await user.click(button('回到基座'));
    await setNumber(user, 'steps', '11');
    await user.click(button('提示詞與設定'));

    expect(number('steps')).toHaveValue(5);
    await user.click(field(2));
    expect(number('steps')).toHaveValue(11);
  });

  it.each(['還原', '跟隨基座'])(
    'are given up through %s only after a question when they differ',
    async name => {
      const client = clientWith([promptWith(0, { steps: 9 })]);
      const user = renderStudio('/', client);
      const control = () =>
        name === '還原' ? button(name) : radio('跟隨基座');

      await user.click(control());
      await answer(user, '返回');
      expect(radio('這一組獨立設定')).toBeChecked();

      await user.click(control());
      await answer(user, '跟隨基座');
      await elapse(1000);
      expect(ownOf(client, 0)).toBeNull();
      expect(number('steps')).toHaveValue(5);
    }
  );

  it('are given up without a question when they equal the base', async () => {
    const client = clientWith([promptWith(0, {})]);
    const user = renderStudio('/', client);

    await user.click(button('還原'));
    await elapse(1000);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ownOf(client, 0)).toBeNull();
  });

  it('replace those of the other prompts after a question', async () => {
    const client = clientWith([
      promptWith(0, { steps: 9 }),
      promptWith(1),
      promptWith(2, { steps: 20 }),
    ]);
    const user = renderStudio('/', client);

    await user.click(button('套用到其他組'));
    expect(screen.getByText(/^會取代其他 2 組的設定/)).toBeVisible();
    await answer(user, '返回');
    await elapse(1000);
    expect(ownOf(client, 1)).toBeNull();

    await user.click(button('套用到其他組'));
    await answer(user, '套用');
    await elapse(1000);
    expect(
      batchOf(client).prompts.map(({ settings }) => settings?.steps)
    ).toEqual([9, 9, 9]);
  });

  it('do not keep an invalid text for the next prompt', async () => {
    const user = renderStudio(
      '/',
      clientWith([promptWith(0, {}), promptWith(1, {})])
    );
    await setNumber(user, 'steps', '0');

    await user.click(group(2));

    expect(number('steps')).toHaveValue(5);
  });

  it('survive a change of the text', async () => {
    const client = clientWith([promptWith(0, { steps: 9 })]);
    const user = renderStudio('/', client);

    await user.type(field(1), '，薄霧');
    await elapse(1000);

    expect(batchOf(client).prompts[0].text).toMatch(/，薄霧$/);
    expect(ownOf(client, 0)?.steps).toBe(9);
  });

  it('get a second stage that fits when theirs no longer does', async () => {
    const { secondStage } = defaultSettings();
    const client = clientWith(
      [
        promptWith(0),
        promptWith(1, {
          secondStage: {
            ...secondStage,
            enabled: true,
            modelSetId: 'ink-landscape',
          },
        }),
      ],
      { kind: 'done' }
    );
    renderStudio('/', client);
    await elapse(1000);

    expect(ownOf(client, 1)?.secondStage.modelSetId).toBe('z-image-soft');
    expect(
      screen.getByText(/^第 2 組：第二段的「水墨山水」不能/)
    ).toBeVisible();
  });

  it('come along with a copy of the batch', async () => {
    const client = clientWith([promptWith(0), promptWith(1, { steps: 9 })]);
    const user = renderStudio('/', client);

    await user.click(button('「我的批次」的操作'));
    await user.click(screen.getByRole('menuitem', { name: '複製' }));
    await elapse(0);

    expect(currentStep()).toBe('基座');
    await user.click(button('提示詞與設定'));
    await user.click(group(2, /獨立設定/));
    expect(number('steps')).toHaveValue(9);
  });
});

describe('the selected prompt', () => {
  it('is the one whose text has the focus, a new one, or a neighbour', async () => {
    const user = renderStudio('/', clientWith([promptWith(0), promptWith(1)]));
    const shown = (place: number) =>
      screen.queryByRole('heading', { name: `第 ${place} 組的設定` });
    expect(shown(1)).toBeVisible();

    act(() => field(2).focus());
    expect(shown(2)).toBeVisible();
    await user.click(button('新增一則'));
    expect(shown(3)).toBeVisible();
    expect(group(3, /跟隨基座/)).toHaveAttribute('aria-pressed', 'true');

    await user.click(button('刪除第 1 則'));
    await answer(user, '刪除');
    expect(shown(1)).toBeVisible();
    expect(window.location.search).toContain('prompt=prompt-2');
  });

  it('stays through the menu library, whose switches are then for it', async () => {
    const client = clientWith([promptWith(0), promptWith(1, {})]);
    const user = renderStudio('/', client);
    await user.click(group(2));

    await user.click(screen.getByRole('link', { name: '編輯「基礎風格」' }));
    expect(screen.getByText(/開關決定第 2 組是否套用/)).toBeVisible();
    await user.click(screen.getByRole('switch', { name: '套用「夜色」' }));
    await user.click(screen.getByRole('link', { name: '回到「我的批次」' }));

    expect(
      screen.getByRole('heading', { name: '第 2 組的設定' })
    ).toBeVisible();
    expect(screen.getByRole('article', { name: '夜色' })).toBeVisible();
    expect(ownOf(client, 1)?.menuIds).toContain('menu-night');
    expect(batchOf(client).settings.menuIds).not.toContain('menu-night');
  });

  it('has no switches in the library while it follows the base', async () => {
    const user = renderStudio('/', clientWith([promptWith(0)]));

    await user.click(screen.getByRole('link', { name: 'LoRA 選單庫' }));

    expect(screen.getByText(/第 1 組跟隨基座，所以沒有開關/)).toBeVisible();
    expect(screen.queryByRole('switch', { name: /^套用/ })).toBeNull();
  });

  it('is named with the batch when a menu in use is deleted', async () => {
    const user = renderStudio(
      '/loras?menu=menu-night',
      clientWith([promptWith(0, { menuIds: ['menu-night'] })])
    );

    await user.click(button('刪除'));

    expect(screen.getByText(/^「我的批次」會取消套用/)).toBeVisible();
  });
});

describe('drawing from the prompts', () => {
  it('counts every image when the prompts want different numbers', () => {
    renderStudio(
      '/',
      clientWith([
        promptWith(0),
        promptWith(1, { imagesPerPrompt: 2 }),
        promptWith(2),
      ])
    );

    expect(screen.getByText('3 則，共 8 張')).toBeVisible();
  });

  it('draws only the selected prompt, also while another one is blank', async () => {
    const client = clientWith([
      { ...promptWith(0), text: '' },
      promptWith(1, { imagesPerPrompt: 2 }),
    ]);
    const user = renderStudio('/', client);
    expect(button('只畫這一組')).toBeDisabled();

    await user.click(group(2));
    await user.click(button('只畫這一組'));
    await elapse(5000);

    expect(currentStep()).toBe('生圖與結果');
    expect(batchOf(client).status.kind).toBe('done');
    expect(batchOf(client).images.map(({ promptId }) => promptId)).toEqual([
      'prompt-2',
      'prompt-2',
    ]);
  });

  it('names the prompt whose settings are refused', async () => {
    const client = clientWith([
      promptWith(0),
      promptWith(1, { modelSetId: 'gone' }),
    ]);
    const user = renderStudio('/', client);

    await user.click(button('確認並開始生圖'));
    await elapse(0);

    expect(
      screen.getByText('沒有送出：第 2 則：模型組合「gone」已從設定檔移除。')
    ).toBeVisible();
    expect(currentStep()).toBe('提示詞與設定');
  });

  it('shows the menus that a running prompt draws with, without controls', async () => {
    const client = clientWith(
      [promptWith(0), promptWith(1, { menuIds: ['menu-night'] })],
      { kind: 'queued', work: 'images' }
    );
    const user = renderStudio('/?batch=mine&step=confirm', client);
    await user.click(group(2));

    expect(screen.getByRole('article', { name: '夜色' })).toBeVisible();
    expect(screen.queryByRole('article', { name: '基礎風格' })).toBeNull();
    expect(screen.getByText(/開始生圖時存下的內容/)).toBeVisible();
    expect(radio('跟隨基座')).toBeDisabled();
    expect(screen.queryByRole('button', { name: '只畫這一組' })).toBeNull();
  });
});

describe('a batch that is done', () => {
  const doneClient = (changes: Partial<Batch> = {}) => {
    const prompts = [promptWith(0), promptWith(1)];
    const batch = seedBatch(
      'mine',
      '我的批次',
      '2026-12-31T00:00:00Z',
      { kind: 'done' },
      { images: 6, prompts }
    );
    return createFakeClient({ batches: [{ ...batch, ...changes }] });
  };
  const thumbnails = () =>
    screen.queryAllByRole('button', { name: /^第 \d+ 張(?!的)/ });

  it('draws a changed prompt again, beside the earlier pictures', async () => {
    const client = doneClient();
    const before = batchOf(client).images;
    const user = renderStudio(
      '/?batch=mine&step=confirm&prompt=prompt-2',
      client
    );
    expect(screen.getByText(/新的圖片會加在既有的圖片後面/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^重新產生/ })).toBeNull();

    await user.click(radio('這一組獨立設定'));
    await setNumber(user, '每則張數', '2');
    await setNumber(user, '寬', '1536');
    await user.click(button('只畫這一組'));
    await elapse(0);

    expect(currentStep()).toBe('生圖與結果');
    expect(screen.getByText(/^第 2 輪已完成 0 張，共 2 張。/)).toBeVisible();
    expect(screen.getByText(/0 \/ 2 張/)).toBeVisible();
    expect(
      screen.getByText('取消後，先前的圖片會保留，這一輪不能再繼續。')
    ).toBeVisible();
    expect(thumbnails()).toHaveLength(6);
    const upcoming = screen.getByText('8', { selector: 'li' });
    expect(Number.parseFloat(upcoming.style.aspectRatio)).toBeCloseTo(1.6);
    expect(Number.parseFloat(thumbnails()[0].style.aspectRatio)).toBeCloseTo(
      0.8
    );

    await elapse(5000);
    expect(screen.getByText('共 8 張圖片。')).toBeVisible();
    expect(batchOf(client).images.slice(0, 6)).toEqual(before);
    expect(
      batchOf(client)
        .images.slice(6)
        .map(({ record }) => record.width)
    ).toEqual([1536, 1536]);
  });

  it('leads from a picture to its prompt, unless that is gone', async () => {
    const client = doneClient();
    const user = renderStudio('/?batch=mine', client);
    fireEvent.click(button('第 4 張的詳細資料'));

    await user.click(screen.getByRole('link', { name: '第 2 則提示詞' }));
    expect(currentStep()).toBe('提示詞與設定');
    expect(
      screen.getByRole('heading', { name: '第 2 組的設定' })
    ).toBeVisible();

    await user.click(button('刪除第 2 則'));
    await answer(user, '刪除');
    await elapse(1000);
    await user.click(button('生圖與結果'));
    fireEvent.click(button('第 4 張的詳細資料'));
    expect(screen.queryByRole('link', { name: /則提示詞$/ })).toBeNull();
  });

  it('keeps its base locked', async () => {
    const user = renderStudio('/?batch=mine&step=confirm', doneClient());

    await user.click(button('回到基座'));

    expect(number('steps')).toBeDisabled();
    expect(
      screen.getByText(/基座只能查看。要調整後再畫，請到「提示詞與設定」。/)
    ).toBeVisible();
  });

  it('does not open the large view by itself after its last picture was deleted', async () => {
    const batch = batchOf(doneClient());
    const client = doneClient({ images: batch.images.slice(0, 1) });
    const user = renderStudio('/?batch=mine', client);
    await user.click(button('第 1 張'));
    await user.click(button('刪除圖片'));
    await answer(user, '刪除');
    await elapse(1000);

    await act(() =>
      client.submitBatch('mine', { work: 'images', promptIds: ['prompt-1'] })
    );
    await elapse(5000);

    expect(thumbnails()).toHaveLength(3);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('drops a stored edit of the base, which it cannot take any more', async () => {
    sessionStorage.setItem(
      'studio-batch-edits',
      JSON.stringify({ mine: { settings: { steps: 9 } } })
    );
    const client = doneClient();
    renderStudio('/?batch=mine&step=confirm', client);

    await act(() => client.renameBatch('mine', '改過的名稱'));
    await elapse(1000);

    expect(screen.getByText(/還沒儲存的修改已捨棄/)).toBeVisible();
    expect(batchOf(client).settings.steps).toBe(5);
  });
});

describe('drawing right after the prompts', () => {
  const automatic = () =>
    screen.getByRole('switch', { name: '產生後自動開始生圖' });

  it('is off at first, and not there without prompts to write', async () => {
    const user = renderStudio('/?batch=lake-valley');
    expect(automatic()).not.toBeChecked();
    expect(screen.getByText('產生 4 則，確認後才開始生圖')).toBeVisible();

    await user.click(automatic());
    expect(screen.queryByText(/確認後才開始生圖/)).toBeNull();
    expect(screen.getByText('4 則 × 每則 3 張，共 12 張')).toBeVisible();

    await user.click(radio('直接使用'));
    expect(
      screen.queryByRole('switch', { name: '產生後自動開始生圖' })
    ).toBeNull();
  });

  it('goes on to the pictures without a confirmation', async () => {
    const client = createFakeClient();
    const user = renderStudio('/?batch=lake-valley', client);
    await user.click(automatic());
    await user.click(button('產生提示詞'));
    await elapse(0);
    expect(currentStep()).toBe('提示詞與設定');
    expect(screen.getByText(/全部產生後自動開始生圖。$/)).toBeVisible();

    await elapse(22_000);

    expect(currentStep()).toBe('生圖與結果');
    expect(screen.getByText('共 12 張圖片。')).toBeVisible();
  });
});
