import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { BatchSettings, BatchStatus } from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { holdExitAnimations } from '@/test/exitAnimation';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

const CREATED_AT = '2026-12-31T00:00:00Z';
const INTERRUPTED: BatchStatus = {
  kind: 'interrupted',
  work: 'images',
  reason: '引擎已停止',
};
const REFERENCE = { id: 'reference-1', fileName: 'lake.png' };

const clientWith = (
  status: BatchStatus,
  images: number,
  settings: Partial<BatchSettings> = {}
) =>
  createFakeClient({
    batches: [
      seedBatch('mine', '我的批次', CREATED_AT, status, {
        images,
        prompts: 1,
        settings: { imagesPerPrompt: 4, ...settings },
      }),
    ],
  });

const pane = () => screen.getByRole('region', { name: '圖片與紀錄' });
const shownPicture = () =>
  within(pane()).getByRole('button', { name: /^放大第/ });
const thumbnails = () =>
  screen.queryAllByRole('button', { name: /^第 \d+ 張/ });
const dialog = () => screen.getByRole('dialog');
const progressBar = () =>
  screen.queryByRole('progressbar', { name: '批次進度' });
const imageIds = (client: StudioClient) =>
  loadedSnapshot(client).batches[0].images.map(({ id }) => id);
const comparison = () => screen.queryByRole('switch', { name: '和參考圖並排' });

const answerDeletion = async (
  user: ReturnType<typeof renderStudio>,
  answer: '刪除' | '返回'
) => {
  await user.click(button('刪除圖片'));
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: answer,
    })
  );
  await elapse(500);
};

describe('while the batch draws', () => {
  it('shows the newest picture until the user selects one', async () => {
    const client = clientWith(INTERRUPTED, 1, { imagesPerPrompt: 6 });
    const user = renderStudio('/', client);
    expect(shownPicture()).toHaveAccessibleName('放大第 1 張圖片');

    await act(() => client.resumeBatch('mine'));
    await elapse(700);
    expect(thumbnails()).toHaveLength(2);
    expect(shownPicture()).toHaveAccessibleName('放大第 2 張圖片');
    expect(button('第 2 張')).toHaveAttribute('aria-pressed', 'true');

    await user.click(button('第 1 張'));
    await elapse(700);
    expect(thumbnails().length).toBeGreaterThan(2);
    expect(shownPicture()).toHaveAccessibleName('放大第 1 張圖片');
  });

  it('keeps the picture that is open in the large view', async () => {
    const client = clientWith(INTERRUPTED, 1);
    const user = renderStudio('/', client);
    await act(() => client.resumeBatch('mine'));

    await user.click(shownPicture());
    await elapse(5000);

    expect(loadedSnapshot(client).batches[0].images).toHaveLength(4);
    expect(dialog()).toHaveAccessibleName('第 1 張圖片');
  });

  it('stays in the step and on the picture when the batch is done', async () => {
    const client = clientWith(INTERRUPTED, 2);
    renderStudio('/', client);
    const heading = screen.getByRole('heading', { name: '我的批次' });

    await act(() => client.resumeBatch('mine'));
    await elapse(200);
    const percent = Number(progressBar()!.getAttribute('aria-valuenow'));
    expect(percent).toBeGreaterThanOrEqual(50);
    expect(percent).toBeLessThan(75);
    expect(screen.getByText(/^取消後/)).toBeVisible();
    await elapse(5000);

    expect(loadedSnapshot(client).batches[0].status.kind).toBe('done');
    expect(currentStep()).toBe('生圖與結果');
    expect(heading).toBeVisible();
    expect(shownPicture()).toHaveAccessibleName('放大第 4 張圖片');
    expect(progressBar()).toBeNull();
    expect(screen.queryByText(/^取消後/)).toBeNull();
  });

  it('says where the pictures will be', () => {
    renderStudio('/', clientWith({ kind: 'queued', work: 'images' }, 0));

    expect(within(pane()).getByText('圖片完成後會顯示在這裡。')).toBeVisible();
    expect(within(pane()).queryByRole('button')).toBeNull();
  });
});

describe('the large view', () => {
  it('shows and saves the original, and gives the focus back', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    await user.click(button('第 2 張'));
    const src = client.imageUrl('mine-image-2');

    await user.click(shownPicture());

    expect(
      within(dialog()).getByRole('img', { name: '第 2 張圖片' })
    ).toHaveAttribute('src', src);
    const download = within(dialog()).getByRole('link', { name: '下載 PNG' });
    expect(download).toHaveAttribute('href', src);
    expect(download).toHaveAttribute('download', '我的批次 第 2 張.png');
    await user.click(button('關閉'));
    await elapse(500);
    expect(shownPicture()).toHaveFocus();
  });

  it('closes when its picture is deleted elsewhere', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    await user.click(shownPicture());

    await act(() => client.deleteImage('mine-image-1'));
    await elapse(500);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(shownPicture()).toHaveFocus();
  });

  it('offers no comparison without a reference image', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 4));
    expect(screen.queryByText('參考圖')).toBeNull();

    await user.click(shownPicture());

    expect(comparison()).toBeNull();
  });

  it('puts the reference image next to the picture', async () => {
    const client = clientWith({ kind: 'done' }, 4, { reference: REFERENCE });
    const user = renderStudio('/', client);
    await user.click(shownPicture());
    expect(within(dialog()).getAllByRole('img')).toHaveLength(1);

    await user.click(comparison()!);

    expect(
      within(dialog()).getByRole('img', { name: '參考圖' })
    ).toHaveAttribute('src', client.referenceUrl('reference-1'));
    expect(
      within(dialog()).getByRole('img', { name: '第 1 張圖片' })
    ).toBeVisible();
  });

  it('opens the reference image alone', async () => {
    const user = renderStudio(
      '/',
      clientWith({ kind: 'queued', work: 'images' }, 0, {
        reference: REFERENCE,
      })
    );
    expect(within(pane()).getByText('lake.png')).toBeVisible();

    await user.click(button('放大參考圖'));

    expect(dialog()).toHaveAccessibleName('參考圖');
    expect(comparison()).toBeNull();
    await user.keyboard('{Escape}');
    await elapse(500);
    expect(button('放大參考圖')).toHaveFocus();
  });
});

describe('deleting a picture', () => {
  it('asks first, and keeps the picture when the user goes back', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);

    await user.click(button('刪除圖片'));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      '圖片與它的紀錄會一起刪除，不能復原。'
    );
    await user.click(button('返回'));
    await elapse(500);

    expect(loadedSnapshot(client).batches[0].images).toHaveLength(4);
    expect(button('刪除圖片')).toHaveFocus();
  });

  it('selects the next picture, and the one before after the last', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    const shownUrl = () =>
      shownPicture().querySelector('img')!.getAttribute('src');
    await user.click(button('第 3 張'));

    await answerDeletion(user, '刪除');
    expect(shownUrl()).toBe(client.imageUrl('mine-image-4'));
    expect(button('第 3 張')).toHaveAttribute('aria-pressed', 'true');
    expect(button('刪除圖片')).toHaveFocus();

    await answerDeletion(user, '刪除');
    expect(shownUrl()).toBe(client.imageUrl('mine-image-2'));
    expect(screen.getByText('共 2 張圖片。')).toBeVisible();
    expect(screen.getByText(/^2 張，/)).toBeVisible();
  });

  it('leaves a batch that still opens after the last one', async () => {
    const client = clientWith({ kind: 'cancelled' }, 1);
    const user = renderStudio('/', client);

    await answerDeletion(user, '刪除');

    expect(screen.getByText('沒有圖片。')).toBeVisible();
    expect(within(pane()).getByText('這個批次沒有圖片。')).toBeVisible();
    expect(screen.queryByRole('button', { name: '刪除圖片' })).toBeNull();
    expect(screen.getByRole('heading', { name: '我的批次' })).toHaveFocus();
    await user.click(button('設定'));
    await user.click(button('生圖與結果'));
    expect(screen.getByText('沒有圖片。')).toBeVisible();
  });

  it('deletes one picture when the user clicks twice', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    holdExitAnimations();
    await user.click(button('刪除圖片'));
    const confirm = button('刪除');

    await user.click(confirm);
    expect(confirm).toBeInTheDocument();
    await user.click(confirm);
    await elapse(500);

    expect(imageIds(client)).toEqual([
      'mine-image-2',
      'mine-image-3',
      'mine-image-4',
    ]);
  });

  it('closes the question when the picture is deleted elsewhere', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    holdExitAnimations();
    await user.click(button('刪除圖片'));
    const question = screen.getByRole('alertdialog');
    const confirm = button('刪除');

    await act(() => client.deleteImage('mine-image-1'));
    await user.click(confirm);
    await elapse(500);

    expect(imageIds(client)).toHaveLength(3);
    expect(question).toHaveAttribute('data-state', 'closed');
  });

  it('keeps asking about the same picture when its place changes', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    await user.click(button('第 3 張'));
    await user.click(button('刪除圖片'));

    await act(() => client.deleteImage('mine-image-1'));
    await user.click(button('刪除'));
    await elapse(500);

    expect(imageIds(client)).toEqual(['mine-image-2', 'mine-image-4']);
  });

  it('clears what the last redraw said', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    await user.click(button('重畫'));
    await elapse(0);
    expect(screen.getByText(/^第 1 張已送出重畫/)).toBeVisible();

    await answerDeletion(user, '刪除');

    expect(screen.queryByText(/已送出重畫/)).toBeNull();
  });

  it('clears why the last redraw failed', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', {
      ...client,
      redrawImage: async () => {
        throw new Error('引擎忙碌');
      },
    });
    await user.click(button('重畫'));
    await elapse(0);
    expect(screen.getByText(/引擎忙碌/)).toBeVisible();

    await answerDeletion(user, '刪除');

    expect(screen.queryByText(/引擎忙碌/)).toBeNull();
  });

  it.each([
    ['重畫', '第 3 張已送出重畫'],
    ['載回設定', '沒有載回第 3 張的設定：引擎忙碌'],
  ])(
    'clears the message of %s when a deletion elsewhere moves the picture',
    async (name, message) => {
      const client = clientWith({ kind: 'done' }, 4);
      const user = renderStudio('/', {
        ...client,
        restoreSettings: async () => {
          throw new Error('引擎忙碌');
        },
      });
      const shownMessage = () => screen.queryByText(new RegExp(`^${message}`));
      await user.click(button('第 3 張'));
      await user.click(button(name));
      await elapse(1000);
      await act(() => client.deleteImage('mine-image-4'));
      expect(shownMessage()).toBeVisible();

      await act(() => client.deleteImage('mine-image-1'));

      expect(shownMessage()).toBeNull();
    }
  );

  it('is not offered while the batch can still go on', () => {
    renderStudio('/', clientWith(INTERRUPTED, 2));

    expect(button('重畫')).toBeVisible();
    expect(screen.queryByRole('button', { name: '刪除圖片' })).toBeNull();
  });

  it('says why it failed, and keeps the picture', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', {
      ...client,
      deleteImage: async () => {
        throw new Error('檔案正在使用');
      },
    });

    await answerDeletion(user, '刪除');

    expect(screen.getByText('檔案正在使用')).toBeVisible();
    expect(shownPicture()).toHaveAccessibleName('放大第 1 張圖片');
    expect(thumbnails()).toHaveLength(4);
  });
});
