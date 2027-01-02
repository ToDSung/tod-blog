import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { loadedSnapshot, withSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

it.each([
  ['landscape', 'alpine-lake', '生圖中', 1280 / 768],
  ['portrait', 'snow-dusk', '暫停', 768 / 960],
])(
  'shows finished and unfinished %s pictures in their ratio',
  (_, batchId, label, ratio) => {
    renderStudio(`/?batch=${batchId}`);

    for (const picture of [
      button('第 1 張'),
      screen.getByText(label, { selector: 'li' }),
    ]) {
      expect(Number.parseFloat(picture.style.aspectRatio)).toBeCloseTo(ratio);
    }
  }
);

it('shows the progress of the batch and of the current picture', () => {
  renderStudio('/?batch=alpine-lake');

  expect(
    screen.getByText('已完成 5 張，共 12 張。正在畫第 6 張。')
  ).toBeVisible();
  expect(screen.getByText('目前這張圖：取樣 3 / 5')).toBeVisible();
  expect(
    screen.getByRole('progressbar', { name: '目前這張圖的取樣進度' })
  ).toHaveAttribute('aria-valuenow', '60');
});

it('says what a queued batch waits for, and has the focus', async () => {
  const user = renderStudio('/?batch=coast-dawn');
  await user.click(button('確認並開始生圖'));
  await elapse(0);
  expect(screen.getByRole('heading', { name: '海岸晨光' })).toHaveFocus();

  await user.click(screen.getByRole('button', { name: /^荒原夜色/ }));
  expect(
    screen.getByText('已完成 0 張，共 9 張。排在「海岸晨光」後面。')
  ).toBeVisible();
});

it('names the engine when no batch is ahead', () => {
  renderStudio('/?batch=moor-night');

  expect(
    screen.getByText('已完成 0 張，共 9 張。等待 ComfyUI 就緒。')
  ).toBeVisible();
});

it.each([
  [1000, 9000, '可用 RAM 不足'],
  [9000, 1000, '可用 commit 不足'],
  [1000, 1000, '可用 RAM 與可用 commit 不足'],
  [9000, 9000, '資源不足'],
])(
  'says what is short with %i MiB of RAM and %i MiB of commit',
  (ram, commit, text) => {
    const client = createFakeClient();
    const { resources } = loadedSnapshot(client);
    renderStudio(
      '/?batch=snow-dusk',
      withSnapshot(client, {
        resources: {
          ...resources,
          ram: { availableMib: ram, warnBelowMib: 1280 },
          commit: { availableMib: commit, warnBelowMib: 2048 },
        },
      })
    );

    expect(
      screen.getByText(`已完成 4 張，共 12 張。${text}，第 5 張還沒有送出。`)
    ).toBeVisible();
  }
);

it.each(['confirm', 'images'])(
  'offers both ways out of an interrupted batch in the step %s',
  async step => {
    const user = renderStudio(`/?batch=cliff-rain&step=${step}`);

    expect(screen.getByText(/^(?!批次).*ComfyUI 沒有回應。/)).toBeVisible();
    expect(
      screen.getByText('取消後，已完成的 4 張圖片會保留，這一輪不能再繼續。')
    ).toBeVisible();
    expect(button('繼續批次')).toBeEnabled();
    await user.click(button('取消批次'));
    await user.click(button('生圖與結果'));

    expect(currentStep()).toBe('生圖與結果');
    expect(
      screen.getAllByRole('button', { name: /^第 \d+ 張(?!的)/ })
    ).toHaveLength(5);
  }
);

it.each([
  ['direct', 0, 0, '取消後回到「編輯中」，設定會保留。', '基座'],
  [
    'generate',
    2,
    1,
    '取消後回到「待確認」，2 則提示詞會保留。',
    '提示詞與設定',
  ],
] as const)(
  'says where a cancelled batch without finished images goes: %s',
  async (promptMode, prompts, images, text, step) => {
    const batch = seedBatch(
      'mine',
      '我的批次',
      '2026-12-31T00:00:00Z',
      { kind: 'interrupted', work: 'images', reason: '引擎已停止' },
      { images, prompts, settings: { promptMode } }
    );
    const user = renderStudio(
      '/',
      createFakeClient({
        batches: [
          {
            ...batch,
            images: batch.images.map(image => ({
              ...image,
              state: 'incomplete',
            })),
          },
        ],
      })
    );
    expect(screen.getByText(text)).toBeVisible();

    await user.click(button('取消批次'));

    expect(currentStep()).toBe(step);
  }
);

it('gives the focus to the heading when the pressed button goes away', async () => {
  const user = renderStudio('/?batch=cliff-rain');

  await user.click(button('繼續批次'));
  await elapse(0);

  expect(screen.getByRole('heading', { name: '雨中的斷崖' })).toHaveFocus();
});

it('announces that it draws, but not every picture', async () => {
  const user = renderStudio('/?batch=cliff-rain');
  const region = screen.getByText(/^批次的狀態是/);
  expect(region).toHaveTextContent('「中斷」');

  await user.click(button('繼續批次'));
  await elapse(0);
  const announced = region.textContent;
  expect(announced).toBe('批次的狀態是「生圖」。');
  await elapse(600);

  expect(screen.getByText(/正在畫第 6 張/)).toBeVisible();
  expect(region.textContent).toBe(announced);
});
