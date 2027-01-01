import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createPendingClient } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, elapse, renderStudio } from '@/test/renderStudio';

const actionsOf = (name: string) =>
  screen.queryByRole('button', { name: `「${name}」的操作` });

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
});
