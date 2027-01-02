import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  createPendingClient,
  loadedSnapshot,
  withSnapshot,
} from '@/test/clients';
import { holdExitAnimations } from '@/test/exitAnimation';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

const actionsOf = (name: string) =>
  screen.queryByRole('button', { name: `「${name}」的操作` });

const selectedBatch = (name: RegExp) =>
  screen.getByRole('button', { current: true, name });

const copyBatch = async (
  user: ReturnType<typeof renderStudio>,
  name: string
) => {
  vi.setSystemTime(new Date(2026, 6, 15, 9, 5));
  await user.click(button(`「${name}」的操作`));
  await user.click(screen.getByRole('menuitem', { name: '複製' }));
  await elapse(0);
};

describe('BatchList', () => {
  it('deletes a batch only after the user confirms', async () => {
    const user = renderStudio('/?batch=lake-valley');
    const chooseDelete = async () => {
      await user.click(button('「湖泊與山谷」的操作'));
      await user.click(screen.getByRole('menuitem', { name: '刪除' }));
    };

    await chooseDelete();
    await user.click(button('返回'));
    await elapse(500);
    expect(actionsOf('湖泊與山谷')).toHaveFocus();

    await chooseDelete();
    await user.click(button('刪除'));
    expect(actionsOf('湖泊與山谷')).toBeNull();
    expect(window.location.search).toBe('?batch=misty-terraces&step=confirm');
    await elapse(500);
    expect(actionsOf('霧中梯田')).toHaveFocus();
  });

  it('sends one request when the user clicks twice', async () => {
    const client = createFakeClient();
    const deleteBatch = vi.fn(client.deleteBatch);
    const user = renderStudio('/', { ...client, deleteBatch });
    await user.click(button('「湖泊與山谷」的操作'));
    holdExitAnimations();
    await user.click(screen.getByRole('menuitem', { name: '刪除' }));
    const confirm = button('刪除');

    await user.click(confirm);
    expect(confirm).toBeInTheDocument();
    await user.click(confirm);
    await elapse(500);

    expect(deleteBatch.mock.calls).toEqual([['lake-valley']]);
  });

  it('closes the question when the batch is deleted elsewhere', async () => {
    const client = createFakeClient();
    const deleteBatch = vi.fn(client.deleteBatch);
    const user = renderStudio('/', { ...client, deleteBatch });
    await user.click(button('「湖泊與山谷」的操作'));
    await user.click(screen.getByRole('menuitem', { name: '刪除' }));

    await act(() => client.deleteBatch('lake-valley'));
    await elapse(500);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(button('新批次')).toHaveFocus();
    expect(deleteBatch).not.toHaveBeenCalled();
  });

  it.each([
    [2, '「留下的」的操作'],
    [1, '新批次'],
  ])(
    'has the focus after the last of %i batches is deleted',
    async (count, name) => {
      const batches = ['留下的', '刪掉的'].map(batchName =>
        seedBatch(batchName, batchName, '2026-12-31T00:00:00Z', {
          kind: 'draft',
        })
      );
      const user = renderStudio(
        '/',
        createFakeClient({ batches: batches.slice(-count) })
      );

      await user.click(button('「刪掉的」的操作'));
      await user.click(screen.getByRole('menuitem', { name: '刪除' }));
      await user.click(button('刪除'));
      await elapse(500);

      expect(button(name)).toHaveFocus();
    }
  );

  it.each([
    ['湖泊與山谷', '設定與提示詞會一起刪除，不能復原。'],
    ['海岸晨光', '設定與提示詞會一起刪除，不能復原。'],
    ['雨中的斷崖', '設定、提示詞與 4 張圖片會一起刪除，不能復原。'],
    ['秋日林道', '設定、提示詞與 8 張圖片會一起刪除，不能復原。'],
    ['沙丘與風', '設定、提示詞與 5 張圖片會一起刪除，不能復原。'],
  ])('says what goes with %s, and deletes it', async (name, text) => {
    const user = renderStudio();
    await user.click(button(`「${name}」的操作`));
    await user.click(screen.getByRole('menuitem', { name: '刪除' }));

    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(text);
    await user.click(button('刪除'));

    expect(actionsOf(name)).toBeNull();
  });

  it.each([true, false])(
    'says that closing the server clears everything only if it does: %s',
    clearsOnExit => {
      renderStudio('/', withSnapshot(createFakeClient(), { clearsOnExit }));

      expect(
        screen.queryAllByText('關閉 server 時會清除批次與圖片。')
      ).toHaveLength(clearsOnExit ? 1 : 0);
    }
  );

  it('offers no delete for a batch that is running', async () => {
    const user = renderStudio();

    await user.click(button('「高山湖泊」的操作'));

    expect(screen.getByRole('menuitem', { name: '改名' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: '刪除' })).toBeNull();
  });

  it('creates one batch at a time', async () => {
    const { client, finish } = createPendingClient('createBatch');
    const user = renderStudio('/', client);

    await user.click(button('新批次'));
    expect(button('新批次')).toBeDisabled();

    await finish();
    expect(button('新批次')).toBeEnabled();
  });

  it.each([
    ['resumeBatch', '繼續批次'],
    ['cancelBatch', '取消批次'],
  ] as const)('accepts %s once', async (operation, label) => {
    const { client, finish } = createPendingClient(operation);
    const user = renderStudio('/?batch=cliff-rain', client);

    await user.click(button(label));
    expect(button('繼續批次')).toBeDisabled();
    expect(button('取消批次')).toBeDisabled();

    await finish();
    expect(button(label)).toBeEnabled();
  });

  it('renames a batch', async () => {
    const user = renderStudio();
    await user.click(button('「高山湖泊」的操作'));
    await user.click(screen.getByRole('menuitem', { name: '改名' }));

    const input = screen.getByRole('textbox', { name: '批次名稱' });
    await user.clear(input);
    await user.type(input, '清晨的湖');
    await user.click(button('儲存'));

    expect(actionsOf('清晨的湖')).toBeVisible();
    expect(actionsOf('高山湖泊')).toBeNull();
    await elapse(500);
    expect(actionsOf('清晨的湖')).toHaveFocus();
  });

  it('gives the focus back when the user leaves the name as it is', async () => {
    const user = renderStudio();
    await user.click(button('「高山湖泊」的操作'));
    await user.click(screen.getByRole('menuitem', { name: '改名' }));

    await user.click(button('返回'));
    await elapse(500);

    expect(actionsOf('高山湖泊')).toHaveFocus();
  });

  it('opens the copy of a batch with prompts on the settings', async () => {
    const user = renderStudio('/?batch=coast-dawn');
    const prompts = () =>
      screen
        .getAllByRole<HTMLTextAreaElement>('textbox', { name: /^第 \d+ 則/ })
        .map(({ value }) => value);
    const original = prompts();

    await copyBatch(user, '海岸晨光');

    expect(selectedBatch(/^7\/15\s09:05/)).toBeVisible();
    expect(currentStep()).toBe('基座');
    await user.click(button('提示詞與設定'));
    expect(currentStep()).toBe('提示詞與設定');
    expect(original).toHaveLength(4);
    expect(prompts()).toEqual(original);
  });

  it('copies a draft as a draft', async () => {
    const user = renderStudio('/');

    await copyBatch(user, '湖泊與山谷');

    expect(selectedBatch(/^7\/15\s09:05/)).toBeVisible();
    expect(currentStep()).toBe('基座');
    expect(button('提示詞與設定')).toBeDisabled();
    expect(screen.queryByText(/已刪除的選單/)).toBeNull();
  });

  it('saves the latest edits before it copies', async () => {
    const user = renderStudio('/?batch=lake-valley');
    const width = () => screen.getByRole('spinbutton', { name: '寬' });
    await user.tripleClick(width());
    await user.keyboard('640');

    await copyBatch(user, '湖泊與山谷');

    expect(selectedBatch(/^7\/15\s09:05/)).toBeVisible();
    expect(width()).toHaveValue(640);
  });

  it('makes no copy when the edits cannot be saved, and says why', async () => {
    const client = createFakeClient();
    const before = loadedSnapshot(client).batches.length;
    const user = renderStudio('/?batch=lake-valley', {
      ...client,
      saveBatch: () => Promise.reject(new Error('磁碟已滿')),
    });
    await user.tripleClick(screen.getByRole('spinbutton', { name: '寬' }));
    await user.keyboard('640');

    await copyBatch(user, '湖泊與山谷');

    expect(screen.getByText('磁碟已滿')).toBeVisible();
    expect(loadedSnapshot(client).batches).toHaveLength(before);
    expect(selectedBatch(/^湖泊與山谷\s*編輯中/)).toBeVisible();
  });

  it('names the deleted menus that the copy lacks', async () => {
    const client = createFakeClient();
    await client.deleteMenu('menu-weather');
    const user = renderStudio('/', client);

    await copyBatch(user, '沙丘與風');

    expect(
      screen.getByText('「沙丘與風」的複本少了已刪除的選單：「天氣隨機」')
    ).toBeVisible();
  });
});
