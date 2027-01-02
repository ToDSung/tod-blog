import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { BatchSettings, BatchStatus } from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { holdExitAnimations } from '@/test/exitAnimation';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import {
  button,
  currentStep,
  elapse,
  openDetails,
  renderStudio,
} from '@/test/renderStudio';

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

const pane = () => screen.getByRole('region', { name: '詳細資料' });
const shownPicture = () =>
  within(pane()).getByRole('button', { name: /^放大第/ });
const thumbnails = () =>
  screen.queryAllByRole('button', { name: /^第 \d+ 張(?!的)/ });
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

const selectedPlace = () =>
  thumbnails()
    .find(element => element.getAttribute('aria-pressed') === 'true')
    ?.getAttribute('aria-label');
const moveButton = (name: '上一張' | '下一張') =>
  within(dialog()).getByRole('button', { name });
const largePicture = () =>
  within(dialog()).getByRole('img', { name: /^第 \d+ 張圖片$/ });

describe('while the batch draws', () => {
  it('selects the newest picture until the user selects one', async () => {
    const client = clientWith(INTERRUPTED, 1, { imagesPerPrompt: 6 });
    renderStudio('/', client);
    expect(selectedPlace()).toBe('第 1 張');

    await act(() => client.resumeBatch('mine'));
    await elapse(700);
    expect(thumbnails()).toHaveLength(2);
    expect(selectedPlace()).toBe('第 2 張');

    openDetails(1);
    await elapse(700);
    expect(thumbnails().length).toBeGreaterThan(2);
    expect(selectedPlace()).toBe('第 1 張');
    expect(shownPicture()).toHaveAccessibleName('放大第 1 張圖片');
  });

  it('keeps the picture that is open in the large view', async () => {
    const client = clientWith(INTERRUPTED, 1);
    const user = renderStudio('/', client);
    await act(() => client.resumeBatch('mine'));

    await user.click(button('第 1 張'));
    await elapse(5000);

    expect(loadedSnapshot(client).batches[0].images).toHaveLength(4);
    expect(dialog()).toHaveAccessibleName('第 1 張，共 4 張');
  });

  it('keeps the picture that the user moved to with a key', async () => {
    const client = clientWith(INTERRUPTED, 2, { imagesPerPrompt: 6 });
    const user = renderStudio('/', client);
    await act(() => client.resumeBatch('mine'));

    await user.keyboard('{ArrowLeft}');
    await elapse(700);

    expect(thumbnails().length).toBeGreaterThan(2);
    expect(selectedPlace()).toBe('第 1 張');
  });

  it('stays in the step and on the newest picture when the batch is done', async () => {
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
    expect(selectedPlace()).toBe('第 4 張');
    expect(progressBar()).toBeNull();
    expect(screen.queryByText(/^取消後/)).toBeNull();
  });
});

describe('the details', () => {
  it('open with the magnifier and follow the selection until they are closed', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 4));
    expect(screen.queryByRole('region', { name: '詳細資料' })).toBeNull();

    await user.click(button('第 3 張的詳細資料'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      within(pane()).getByRole('heading', { name: '第 3 張的詳細資料' })
    ).toBeVisible();

    await user.click(button('第 2 張'));
    await user.keyboard('{Escape}');
    await elapse(500);
    expect(shownPicture()).toHaveAccessibleName('放大第 2 張圖片');

    await user.click(button('關閉詳細資料'));
    expect(screen.queryByRole('region', { name: '詳細資料' })).toBeNull();
    expect(button('第 2 張')).toHaveFocus();
  });

  it('open for a record without a picture, which cannot be enlarged', async () => {
    const user = renderStudio('/?batch=cliff-rain&step=images');

    await user.click(button('第 5 張，未完成'));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      within(pane()).getByText('這張圖未完成，只有紀錄，沒有圖片。')
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: '下載 PNG' })).toBeNull();
  });

  it('save the original', () => {
    const client = clientWith({ kind: 'done' }, 4);
    renderStudio('/', client);
    openDetails(2);

    const download = within(pane()).getByRole('link', { name: '下載 PNG' });
    expect(download).toHaveAttribute('href', client.imageUrl('mine-image-2'));
    expect(download).toHaveAttribute('download', '我的批次 第 2 張.png');
  });
});

describe('the arrow keys in the grid', () => {
  it('select the neighbour, and stop at both ends', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));

    await user.keyboard('{ArrowLeft}');
    expect(selectedPlace()).toBe('第 1 張');
    await user.keyboard('{ArrowRight}');
    expect(selectedPlace()).toBe('第 2 張');
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(selectedPlace()).toBe('第 3 張');
    await user.keyboard('{ArrowLeft}');
    expect(selectedPlace()).toBe('第 2 張');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('include a record without a picture', async () => {
    const user = renderStudio('/?batch=cliff-rain&step=images');
    openDetails(4);

    await user.keyboard('{ArrowRight}');

    expect(selectedPlace()).toBe('第 5 張，未完成');
  });

  it('take the focus along only from a thumbnail', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));
    button('第 1 張').focus();
    await user.keyboard('{ArrowRight}');
    expect(button('第 2 張')).toHaveFocus();

    const settings = button('設定');
    settings.focus();
    await user.keyboard('{ArrowRight}');
    expect(selectedPlace()).toBe('第 3 張');
    expect(settings).toHaveFocus();
  });

  it.each(['Shift', 'Control', 'Alt', 'Meta'])(
    'do nothing together with %s',
    async modifier => {
      const user = renderStudio('/', clientWith({ kind: 'done' }, 3));

      await user.keyboard(`{${modifier}>}{ArrowRight}{/${modifier}}`);

      expect(selectedPlace()).toBe('第 1 張');
    }
  );

  it('do nothing in a text field', async () => {
    const user = renderStudio(
      '/',
      clientWith({ kind: 'done' }, 3),
      <input aria-label='筆記' />
    );

    await user.click(screen.getByRole('textbox', { name: '筆記' }));
    await user.keyboard('{ArrowRight}');

    expect(selectedPlace()).toBe('第 1 張');
  });

  it('do nothing while a menu or another dialog is open', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));

    await user.click(button('「我的批次」的操作'));
    await user.keyboard('{ArrowRight}');
    await user.click(screen.getByRole('menuitem', { name: '改名' }));
    button('返回').focus();
    await user.keyboard('{ArrowRight}');
    await user.click(button('返回'));
    await elapse(500);
    expect(selectedPlace()).toBe('第 1 張');

    await user.keyboard('{ArrowRight}');
    expect(selectedPlace()).toBe('第 2 張');
  });
});

describe('the large view', () => {
  it('shows and saves the original', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    const src = client.imageUrl('mine-image-2');

    await user.click(button('第 2 張'));

    expect(dialog()).toHaveAccessibleName('第 2 張，共 4 張');
    expect(largePicture()).toHaveAttribute('src', src);
    const download = within(dialog()).getByRole('link', { name: '下載 PNG' });
    expect(download).toHaveAttribute('href', src);
    expect(download).toHaveAttribute('download', '我的批次 第 2 張.png');
  });

  it('moves with the keys and the buttons, and stops at both ends', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));
    await user.click(button('第 2 張'));

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(dialog()).toHaveAccessibleName('第 1 張，共 3 張');
    expect(moveButton('上一張')).toHaveAttribute('aria-disabled', 'true');
    await user.click(moveButton('上一張'));
    expect(dialog()).toHaveAccessibleName('第 1 張，共 3 張');

    await user.click(moveButton('下一張'));
    await user.click(moveButton('下一張'));
    expect(dialog()).toHaveAccessibleName('第 3 張，共 3 張');
    expect(moveButton('下一張')).toHaveAttribute('aria-disabled', 'true');
    expect(moveButton('下一張')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(dialog()).toHaveAccessibleName('第 3 張，共 3 張');
  });

  it('skips a record without a picture', async () => {
    const batch = seedBatch('mine', '我的批次', CREATED_AT, INTERRUPTED, {
      images: 3,
      prompts: 1,
    });
    batch.images[1] = { ...batch.images[1], state: 'incomplete' };
    const user = renderStudio('/', createFakeClient({ batches: [batch] }));
    await user.click(button('第 1 張'));

    await user.keyboard('{ArrowRight}');
    expect(largePicture()).toHaveAccessibleName('第 3 張圖片');
    await user.keyboard('{ArrowLeft}');
    expect(largePicture()).toHaveAccessibleName('第 1 張圖片');
  });

  it('gives the focus to the thumbnail of the picture that it showed last', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 4));
    await user.click(button('第 2 張'));
    await user.keyboard('{ArrowRight}');

    await user.click(button('關閉'));
    await elapse(500);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('第 3 張')).toHaveFocus();
  });

  it('gives the focus back to the details that opened it', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 4));
    openDetails(2);
    await user.click(shownPicture());
    await user.keyboard('{ArrowRight}{Escape}');
    await elapse(500);

    expect(shownPicture()).toHaveAccessibleName('放大第 3 張圖片');
    expect(shownPicture()).toHaveFocus();
  });

  it('shows the neighbour of a deleted picture, and closes after the last one', async () => {
    const client = clientWith({ kind: 'done' }, 3);
    const user = renderStudio('/', client);
    await user.click(button('第 2 張'));

    await answerDeletion(user, '刪除');
    expect(largePicture()).toHaveAttribute(
      'src',
      client.imageUrl('mine-image-3')
    );
    await answerDeletion(user, '刪除');
    expect(largePicture()).toHaveAttribute(
      'src',
      client.imageUrl('mine-image-1')
    );
    expect(dialog()).toHaveAccessibleName('第 1 張，共 1 張');
    await answerDeletion(user, '刪除');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('沒有圖片。')).toBeVisible();
    expect(screen.getByRole('heading', { name: '我的批次' })).toHaveFocus();
  });

  it('closes when only a record without a picture is left', async () => {
    const batch = seedBatch(
      'mine',
      '我的批次',
      CREATED_AT,
      { kind: 'cancelled' },
      { images: 2, prompts: 1 }
    );
    batch.images[1] = { ...batch.images[1], state: 'incomplete' };
    const user = renderStudio('/', createFakeClient({ batches: [batch] }));
    await user.click(button('第 1 張'));

    await answerDeletion(user, '刪除');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('第 1 張，未完成')).toHaveFocus();
  });

  it('keeps the picture while it asks about a deletion', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));
    await user.click(button('第 1 張'));
    await user.click(button('刪除圖片'));

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName(
      '刪除第 1 張圖片？'
    );
    await user.click(button('返回'));
    await elapse(500);
    expect(dialog()).toHaveAccessibleName('第 1 張，共 3 張');

    await user.keyboard('{ArrowRight}');
    expect(dialog()).toHaveAccessibleName('第 2 張，共 3 張');
  });

  it('says what a redraw did', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 3));
    await user.click(button('第 2 張'));

    await user.click(button('重畫'));
    await elapse(0);

    expect(within(dialog()).getByText(/^第 2 張已送出重畫/)).toBeVisible();
  });

  it('offers no comparison without a reference image', async () => {
    const user = renderStudio('/', clientWith({ kind: 'done' }, 4));
    expect(screen.queryByText('參考圖')).toBeNull();

    await user.click(button('第 1 張'));

    expect(comparison()).toBeNull();
  });

  it('keeps the reference image next to the picture after a move', async () => {
    const client = clientWith({ kind: 'done' }, 4, { reference: REFERENCE });
    const user = renderStudio('/', client);
    await user.click(button('第 1 張'));
    expect(within(dialog()).getAllByRole('img')).toHaveLength(1);

    await user.click(comparison()!);
    await user.keyboard('{ArrowRight}');

    expect(
      within(dialog()).getByRole('img', { name: '參考圖' })
    ).toHaveAttribute('src', client.referenceUrl('reference-1'));
    expect(largePicture()).toHaveAccessibleName('第 2 張圖片');
  });

  it('opens the reference image alone', async () => {
    const user = renderStudio(
      '/',
      clientWith({ kind: 'queued', work: 'images' }, 0, {
        reference: REFERENCE,
      })
    );
    expect(screen.getByText('lake.png')).toBeVisible();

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
    openDetails();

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
    openDetails(3);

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
    openDetails();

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
    openDetails();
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
    openDetails();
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
    openDetails(3);
    await user.click(button('刪除圖片'));

    await act(() => client.deleteImage('mine-image-1'));
    await user.click(button('刪除'));
    await elapse(500);

    expect(imageIds(client)).toEqual(['mine-image-2', 'mine-image-4']);
  });

  it('clears what the last redraw said', async () => {
    const client = clientWith({ kind: 'done' }, 4);
    const user = renderStudio('/', client);
    openDetails();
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
    openDetails();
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
      openDetails(3);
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
    openDetails();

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
    openDetails();

    await answerDeletion(user, '刪除');

    expect(screen.getByText('檔案正在使用')).toBeVisible();
    expect(shownPicture()).toHaveAccessibleName('放大第 1 張圖片');
    expect(thumbnails()).toHaveLength(4);
  });
});
