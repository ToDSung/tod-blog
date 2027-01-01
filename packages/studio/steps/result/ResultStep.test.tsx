import { act, fireEvent, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { Batch, BatchStatus, ImageRecord } from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch, seedBatches } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

const CREATED_AT = '2026-12-31T00:00:00Z';

const pane = () => screen.getByRole('region', { name: '圖片與紀錄' });

const batchCount = () =>
  within(
    within(screen.getByRole('complementary', { name: '批次清單' })).getByRole(
      'list'
    )
  ).getAllByRole('listitem').length;

const valueOf = (term: string) =>
  within(pane()).getByText(term, { selector: 'dt' }).nextElementSibling;

/** A finished batch with one picture, whose record the test decides. */
const batchWithRecord = (changes: Partial<ImageRecord>): Batch => {
  const batch = seedBatch(
    'mine',
    '我的批次',
    CREATED_AT,
    { kind: 'done' },
    { images: 1, settings: { promptMode: 'direct', imagesPerPrompt: 1 } }
  );
  const [image] = batch.images;
  return {
    ...batch,
    images: [{ ...image, record: { ...image.record, ...changes } }],
  };
};

const clientWithRecord = (changes: Partial<ImageRecord>) =>
  createFakeClient({ batches: [batchWithRecord(changes)] });

it('shows landscape pictures in their ratio', () => {
  renderStudio('/?batch=autumn-road');

  for (const picture of [
    button('第 1 張'),
    screen.getByRole('img', { name: '第 1 張圖片' }),
  ]) {
    expect(Number.parseFloat(picture.style.aspectRatio)).toBeCloseTo(
      1280 / 768
    );
  }
});

it('shows the whole record', () => {
  renderStudio(
    '/',
    clientWithRecord({
      prompt: '晨霧裡的湖',
      template: '{晨霧|夕照}裡的湖',
      loras: [
        { lora: 'ink-wash', weight: 0.8, drawn: false },
        { lora: 'mist-layer', weight: -0.4846, drawn: true },
      ],
      modelSetName: '柔和組合',
      width: 1024,
      height: 768,
      steps: 7,
      cfg: 1.5,
      sampler: 'dpmpp_2m',
      scheduler: 'normal',
      negativePrompt: '雜訊',
      samplingSeed: 111,
      loraSeed: 222,
      dynamicSeed: 333,
    })
  );

  expect(within(pane()).getByText('晨霧裡的湖')).toBeVisible();
  expect(
    within(pane())
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent)
  ).toEqual(['ink-wash 0.8', 'mist-layer -0.4846（抽中）']);
  for (const [term, value] of [
    ['範本原文', '{晨霧|夕照}裡的湖'],
    ['模型組合', '柔和組合'],
    ['尺寸', '1024 × 768'],
    ['steps', '7'],
    ['CFG', '1.5'],
    ['sampler', 'dpmpp_2m'],
    ['scheduler', 'normal'],
    ['負面提示詞', '雜訊'],
    ['取樣的 seed', '111'],
    ['LoRA 抽選的 seed', '222'],
    ['動態提示詞的 seed', '333'],
  ]) {
    expect(valueOf(term)).toHaveTextContent(value);
  }
});

it('says that no LoRA was applied, and leaves out a template that equals the prompt', () => {
  renderStudio(
    '/',
    clientWithRecord({ loras: [], prompt: '湖', template: '湖' })
  );

  expect(valueOf('實際套用的 LoRA')).toHaveTextContent('沒有套用 LoRA');
  expect(screen.queryByText('範本原文')).toBeNull();
});

it('shows values that are zero or not used', () => {
  renderStudio(
    '/',
    clientWithRecord({
      dynamicSeed: null,
      loras: [{ lora: 'ink-wash', weight: 0, drawn: false }],
      negativePrompt: '',
      template: '',
    })
  );

  expect(within(pane()).getByRole('listitem')).toHaveTextContent('ink-wash 0');
  expect(valueOf('範本原文')).toHaveTextContent('無');
  expect(valueOf('負面提示詞')).toHaveTextContent('無');
  expect(valueOf('動態提示詞的 seed')).toHaveTextContent('沒有使用');
});

it('marks an incomplete record, which can still be drawn again', async () => {
  const user = renderStudio('/?batch=cliff-rain&step=result');

  button('第 5 張，未完成').focus();
  await user.keyboard('{Enter}');

  expect(button('第 5 張，未完成')).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(pane()).getByText('這張圖未完成，只有紀錄，沒有圖片。')
  ).toBeVisible();
  expect(within(pane()).queryByRole('img')).toBeNull();
  await user.click(button('重畫'));
  await elapse(0);
  expect(screen.getByText(/^第 5 張已送出重畫/)).toBeVisible();
});

it('keeps the chosen picture while new ones arrive', async () => {
  const batch = seedBatch(
    'mine',
    '我的批次',
    CREATED_AT,
    { kind: 'interrupted', work: 'images', reason: '引擎已停止' },
    { prompts: 2, images: 3 }
  );
  const client = createFakeClient({ batches: [batch] });
  const user = renderStudio('/?batch=mine&step=result', client);
  await user.click(button('第 2 張'));

  await act(() => client.resumeBatch('mine'));
  await elapse(600);

  expect(button('第 4 張')).toBeVisible();
  expect(button('第 2 張')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('img', { name: '第 2 張圖片' })).toBeVisible();
});

it('starts at the first picture of another batch', async () => {
  const user = renderStudio('/?batch=autumn-road');
  const picture = () => within(pane()).getByRole('img').style.backgroundImage;
  const thumbnail = () => button('第 1 張').style.backgroundImage;
  await user.click(button('第 3 張'));
  const before = picture();

  await user.click(screen.getByRole('button', { name: /^沙丘與風/ }));

  expect(button('第 1 張')).toHaveAttribute('aria-pressed', 'true');
  expect(picture()).toBe(thumbnail());
  expect(picture()).not.toBe(before);
});

it.each<[BatchStatus, string]>([
  [
    { kind: 'queued', work: 'images' },
    '已完成 2 張，共 6 張。等待 ComfyUI 就緒。',
  ],
  [
    { kind: 'generating', samplingStep: 1, stage: 'first' },
    '已完成 2 張，共 6 張。正在畫第 3 張。',
  ],
  [
    { kind: 'paused', work: 'images', since: CREATED_AT },
    '已完成 2 張，共 6 張。可用 RAM 不足，第 3 張還沒有送出。',
  ],
  [
    { kind: 'interrupted', work: 'images', reason: '引擎已停止' },
    '已完成 2 張，共 6 張。引擎已停止。',
  ],
  [{ kind: 'cancelled' }, '已完成 2 張，共 6 張。其餘 4 張不會再畫。'],
])('describes the progress of a batch: %o', (status, text) => {
  const batch = seedBatch('mine', '我的批次', CREATED_AT, status, {
    prompts: 2,
    images: 2,
  });
  renderStudio(
    '/?batch=mine&step=result',
    createFakeClient({ batches: [batch] })
  );

  expect(screen.getByText(text)).toBeVisible();
});

it('counts the records without a picture', () => {
  renderStudio('/?batch=cliff-rain&step=result');

  expect(
    screen.getByText(
      '已完成 4 張，共 12 張。ComfyUI 沒有回應。有 1 張只有紀錄，沒有圖片。'
    )
  ).toBeVisible();
});

it('names the batch that a resumed one waits for', async () => {
  const client = createFakeClient();
  await client.submitBatch('coast-dawn', 'images');
  await client.resumeBatch('cliff-rain');
  renderStudio('/?batch=cliff-rain&step=result', client);

  expect(
    screen.getByText('已完成 4 張，共 12 張。排在「海岸晨光」後面。')
  ).toBeVisible();
});

it('opens a redraw that still waits, with the focus on its heading', async () => {
  const client = createFakeClient();
  await client.submitBatch('coast-dawn', 'images');
  const user = renderStudio('/?batch=autumn-road', client);

  await user.click(button('重畫'));
  await elapse(0);
  await user.click(screen.getByRole('link', { name: '查看新批次' }));
  await elapse(0);

  expect(currentStep()).toBe('生圖');
  expect(
    screen.getByText('已完成 0 張，共 1 張。排在「海岸晨光」後面。')
  ).toBeVisible();
  expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
});

it('leaves the focus on the batch list when another result opens', async () => {
  const user = renderStudio('/?batch=autumn-road');
  const other = screen.getByRole('button', { name: /^沙丘與風/ });

  await user.click(other);
  await elapse(0);

  expect(currentStep()).toBe('結果');
  expect(other).toHaveFocus();
});

it('redraws the picture that was chosen when the button was pressed', async () => {
  const client = createFakeClient();
  const { promise, resolve } = Promise.withResolvers<void>();
  const user = renderStudio('/?batch=autumn-road', {
    ...client,
    redrawImage: async imageId => {
      await promise;
      return client.redrawImage(imageId);
    },
  });

  await user.click(button('第 3 張'));
  await user.click(button('重畫'));
  await user.click(button('第 5 張'));
  await act(async () => resolve());
  await elapse(1000);

  expect(button('第 5 張')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/^第 3 張已送出重畫/)).toBeVisible();
  await user.click(screen.getByRole('link', { name: '查看新批次' }));
  await elapse(0);
  expect(valueOf('取樣的 seed')).toHaveTextContent('482915');
});

it('draws the record again in a new batch, and stays on the picture', async () => {
  const client = createFakeClient();
  const user = renderStudio('/?batch=autumn-road', client);
  const region = within(pane()).getByRole('status');
  await user.click(button('第 3 張'));
  await act(() =>
    client.saveMenu('menu-base', {
      draw: { count: 0, minMultiplier: 1, maxMultiplier: 1, scope: 'own' },
      items: [],
    })
  );
  const record = within(pane()).getByRole('list').textContent;
  const before = batchCount();

  // A double click whose first click has finished its work in between.
  await user.click(button('重畫'));
  await elapse(0);
  fireEvent.click(button('重畫'), { detail: 2 });
  await elapse(0);

  expect(batchCount()).toBe(before + 1);
  expect(button('第 3 張')).toHaveAttribute('aria-pressed', 'true');
  expect(button('重畫')).toHaveFocus();
  expect(region).toHaveTextContent(/^第 3 張已送出重畫/);

  await elapse(1000);
  await user.click(screen.getByRole('link', { name: '查看新批次' }));
  await elapse(0);
  expect(currentStep()).toBe('結果');
  expect(button('結果')).toHaveFocus();

  expect(screen.getByText('已完成 1 張，共 1 張。')).toBeVisible();
  expect(within(pane()).getByRole('list')).toHaveTextContent(record!);
  expect(valueOf('取樣的 seed')).toHaveTextContent('482915');
});

it('loads the settings into a new batch', async () => {
  const user = renderStudio('/?batch=dune-wind');
  const prompt = screen.getByRole('heading', { level: 3 }).nextSibling;
  const text = prompt!.textContent;
  const before = batchCount();

  // The settings have controls where the second click lands.
  await user.click(button('載回設定'));
  await elapse(450);
  fireEvent.click(button('載回設定'), { detail: 2 });
  await elapse(50);

  expect(batchCount()).toBe(before + 1);
  expect(currentStep()).toBe('設定');
  expect(button('設定')).toHaveFocus();
  expect(screen.getByRole('radio', { name: '直接使用' })).toBeChecked();
  expect(screen.getByRole('textbox', { name: '使用者提示詞' })).toHaveValue(
    text
  );
  expect(screen.queryByText(/已刪除的選單/)).toBeNull();
});

it('names the deleted menus until the user has read it', async () => {
  const withoutMenus = seedBatch(
    'plain',
    '空的批次',
    CREATED_AT,
    { kind: 'done' },
    { prompts: 1, images: 3, settings: { menuIds: [] } }
  );
  const client = createFakeClient({
    batches: [withoutMenus, ...seedBatches(Date.now())],
  });
  await client.deleteMenu('menu-base');
  await client.deleteMenu('menu-weather');
  const user = renderStudio('/?batch=dune-wind', client);

  await user.click(button('載回設定'));
  await elapse(60_000);
  await user.click(screen.getByRole('button', { name: /^秋日林道/ }));
  await user.click(button('載回設定'));
  await elapse(60_000);
  await user.click(screen.getByRole('button', { name: /^空的批次/ }));
  await user.click(button('載回設定'));
  await elapse(1000);

  const messages = () =>
    screen.queryAllByText(/已刪除的選單/).map(({ textContent }) => textContent);
  expect(messages().toSorted()).toEqual([
    '從「沙丘與風」載回的設定少了已刪除的選單：「基礎風格」「天氣隨機」',
    '從「秋日林道」載回的設定少了已刪除的選單：「基礎風格」「天氣隨機」',
  ]);
  await user.click(screen.getAllByRole('button', { name: '知道了' })[0]);
  await elapse(1000);
  expect(messages()).toHaveLength(1);
});

it('says why a redraw is refused, and changes nothing', async () => {
  const user = renderStudio(
    '/',
    clientWithRecord({
      loras: [{ lora: 'lost-river', weight: 1, drawn: false }],
    })
  );
  const region = within(pane()).getByRole('status');

  await user.click(button('重畫'));
  await elapse(0);

  expect(region).toHaveTextContent(
    '沒有重畫第 1 張：缺少 LoRA 檔案：lost-river。'
  );
  expect(batchCount()).toBe(1);
  expect(currentStep()).toBe('結果');
  expect(button('重畫')).toHaveFocus();
});

it('says why the settings were not loaded, until the next try', async () => {
  const client = createFakeClient();
  let broken = true;
  const user = renderStudio('/?batch=autumn-road', {
    ...client,
    restoreSettings: async imageId => {
      if (broken) throw new Error('磁碟已滿');
      return client.restoreSettings(imageId);
    },
  });
  const before = batchCount();

  await user.click(button('載回設定'));
  await elapse(0);

  expect(within(pane()).getByRole('status')).toHaveTextContent(
    '沒有載回第 1 張的設定：磁碟已滿'
  );
  expect(batchCount()).toBe(before);
  expect(currentStep()).toBe('結果');
  expect(button('載回設定')).toHaveFocus();
  broken = false;
  await user.click(button('重畫'));
  await elapse(0);
  expect(screen.queryByText(/磁碟已滿/)).toBeNull();
});

it('takes one request at a time, and does not pull back a user who left', async () => {
  const client = createFakeClient();
  await client.deleteMenu('menu-base');
  const { promise, resolve } = Promise.withResolvers<void>();
  const calls: string[] = [];
  const user = renderStudio('/?batch=autumn-road', {
    ...client,
    redrawImage: async imageId => {
      calls.push('redraw');
      return client.redrawImage(imageId);
    },
    restoreSettings: async imageId => {
      calls.push('restore');
      await promise;
      return client.restoreSettings(imageId);
    },
  });

  await user.click(button('載回設定'));
  await elapse(1000);
  await user.click(button('載回設定'));
  await user.click(button('重畫'));
  expect(calls).toEqual(['restore']);
  await user.click(screen.getByRole('button', { name: /^海岸晨光/ }));
  await elapse(100);
  expect(screen.getByText(/^離開結果時還沒處理完/)).toBeVisible();
  await act(async () => resolve());
  await elapse(100);

  expect(currentStep()).toBe('確認提示詞');
  expect(
    loadedSnapshot(client).batches.filter(({ id }) => id.startsWith('batch-'))
  ).toHaveLength(1);
  expect(screen.getByText(/少了已刪除的選單：「基礎風格」$/)).toBeVisible();
});
