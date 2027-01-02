import { act, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { createFakeClient } from '@/test/fake/client';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

const width = () => screen.getByRole('spinbutton', { name: '寬' });

/** A client whose saves wait until the test settles them. */
const createSlowClient = () => {
  const client = createFakeClient();
  const calls: string[] = [];
  const pending: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const slowClient: StudioClient = {
    ...client,
    saveBatch: async (batchId, content) => {
      const { width: savedWidth } = content.settings;
      calls.push(`save ${savedWidth}`);
      await new Promise<void>((resolve, reject) => {
        pending.push({ resolve, reject });
      });
      await client.saveBatch(batchId, content);
      calls.push(`saved ${savedWidth}`);
    },
    submitBatch: (batchId, submission) => {
      calls.push(`submit ${submission.work}`);
      return client.submitBatch(batchId, submission);
    },
  };
  const settle = (error?: Error) =>
    act(async () => {
      const save = pending.shift();
      if (error) save?.reject(error);
      else save?.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });
  return { calls, client: slowClient, settle };
};

const setWidth = async (
  user: ReturnType<typeof renderStudio>,
  value: string
) => {
  await user.tripleClick(width());
  await user.keyboard(value);
};

describe('batch settings', () => {
  it('saves edits after a short pause, in one request', async () => {
    const { calls, client } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await elapse(400);
    await setWidth(user, '512');
    await elapse(400);
    expect(calls).toEqual([]);
    await elapse(400);

    expect(calls).toEqual(['save 512']);
  });

  it('finishes the running save and saves newer edits before it submits', async () => {
    const { calls, client, settle } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await elapse(1000);
    await setWidth(user, '512');
    await elapse(1000);
    await user.click(button('產生提示詞'));
    expect(calls).toEqual(['save 640']);

    await settle();
    expect(calls).toEqual(['save 640', 'saved 640', 'save 512']);
    await settle();
    expect(calls.slice(-2)).toEqual(['saved 512', 'submit prompts']);
  });

  it('does not submit after a failed save, keeps the edits, and can retry', async () => {
    const { calls, client, settle } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await user.click(button('產生提示詞'));
    await settle(new Error('磁碟已滿'));

    expect(screen.getByText('沒有儲存：磁碟已滿')).toBeVisible();
    expect(width()).toHaveValue(640);
    expect(width()).toBeEnabled();
    expect(calls).toEqual(['save 640']);

    await user.click(button('再試一次'));
    await settle();
    expect(screen.queryByText('沒有儲存：磁碟已滿')).toBeNull();
    expect(calls).toEqual(['save 640', 'save 640', 'saved 640']);
  });

  it('keeps unsaved edits when a new snapshot arrives', async () => {
    const { client } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await act(() => client.renameBatch('lake-valley', '新的名稱'));

    expect(button('「新的名稱」的操作')).toBeVisible();
    expect(width()).toHaveValue(640);
  });

  it.each([
    ['batch', () => screen.getByRole('button', { name: /^海岸晨光/ })],
    ['screen', () => screen.getByRole('link', { name: 'LoRA 選單庫' })],
  ])('saves at once when the user switches the %s', async (_, target) => {
    const { calls, client } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await user.click(target());

    expect(calls).toEqual(['save 640']);
  });

  it('shows why the server refused a batch', async () => {
    const client = createFakeClient();
    const user = renderStudio('/?batch=lake-valley', {
      ...client,
      submitBatch: () => Promise.reject(new Error('缺少檔案 old-canvas')),
    });

    await user.click(button('產生提示詞'));

    expect(screen.getByText('沒有送出：缺少檔案 old-canvas')).toBeVisible();
    expect(button('產生提示詞')).toBeEnabled();
  });

  it('locks every field and offers no submit button while the batch runs', () => {
    renderStudio('/?batch=alpine-lake&step=settings');
    const prompts = screen.getByRole('region', { name: '提示詞' });
    const others = screen.getByRole('region', { name: 'LoRA 選單與生圖參數' });

    const fields = [prompts, others].flatMap(region => [
      ...within(region).queryAllByRole('textbox'),
      ...within(region).queryAllByRole('spinbutton'),
      ...within(region).queryAllByRole('combobox'),
      ...within(region).queryAllByRole('switch'),
      ...within(region).queryAllByRole('radio'),
      ...within(region).queryAllByRole('button'),
    ]);
    expect(fields.length).toBeGreaterThan(20);
    expect(fields.filter(field => !field.matches(':disabled'))).toEqual([
      button('存成新批次的預設值'),
    ]);
    for (const name of ['產生提示詞', '重新產生整批', '開始生圖']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('asks before it replaces the prompts of a batch in review', async () => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');

    await user.click(button('重新產生整批'));
    await user.click(button('返回'));
    await user.click(button('提示詞與設定'));
    expect(screen.getAllByRole('textbox', { name: /則提示詞$/ })).toHaveLength(
      4
    );

    await user.click(button('基座'));
    await user.click(button('重新產生整批'));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: '重新產生整批',
      })
    );
    expect(currentStep()).toBe('提示詞與設定');
    expect(screen.getByText(/輪到時開始產生提示詞/)).toBeVisible();
  });

  const DROPPED = '「湖泊與山谷」已經在別處送出，還沒儲存的修改已捨棄。';

  it.each([
    ['before the save starts', 0],
    ['during the save', 1000],
  ])('drops the edits when the batch is locked elsewhere %s', async (_, ms) => {
    const { calls, client, settle } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await elapse(ms);
    await act(() => client.submitBatch('lake-valley', { work: 'prompts' }));
    await settle(new Error('批次已經送出'));
    await elapse(1000);

    expect(screen.getByText(DROPPED)).toBeVisible();
    expect(screen.queryByText(/沒有儲存/)).toBeNull();
    expect(calls).toEqual(
      ms === 0 ? ['submit prompts'] : ['save 640', 'submit prompts']
    );
    await user.click(button('基座'));
    expect(width()).toHaveValue(768);
    await user.click(button('提示詞與設定'));
    await user.click(button('取消批次'));
    expect(width()).toBeEnabled();
    expect(width()).toHaveValue(768);
  });

  it('says nothing about a batch that is deleted during a save', async () => {
    const { client, settle } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await elapse(1000);
    await act(() => client.deleteBatch('lake-valley'));
    await settle(new Error('找不到這個批次'));
    await elapse(100);

    expect(screen.queryByText(/已捨棄|沒有儲存/)).toBeNull();
  });

  it('locks the fields and the submit button while it submits', async () => {
    const { client, settle } = createSlowClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await setWidth(user, '640');
    await user.click(button('產生提示詞'));

    expect(width()).toBeDisabled();
    expect(
      screen.getByRole('textbox', { name: '使用者提示詞' })
    ).toBeDisabled();
    expect(button('產生提示詞')).toBeDisabled();
    await settle();
  });

  it('takes over the defaults of another model set', async () => {
    const user = renderStudio('/?batch=lake-valley');

    await user.click(screen.getByRole('combobox', { name: '模型組合' }));
    await user.click(screen.getByRole('option', { name: 'Z-Image（柔和）' }));

    const numbers = ['寬', '高', 'steps', 'CFG'].map(
      name =>
        screen.getByRole<HTMLInputElement>('spinbutton', { name }).valueAsNumber
    );
    expect(numbers).toEqual([1024, 768, 8, 1.5]);
    expect(screen.getByRole('combobox', { name: 'sampler' })).toHaveTextContent(
      'dpmpp_2m'
    );
    expect(
      screen.getByRole('combobox', { name: 'scheduler' })
    ).toHaveTextContent('normal');
  });

  it('shows the save status only while the settings can change', async () => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');
    expect(screen.getByText('已儲存')).toBeVisible();

    await user.click(screen.getByRole('button', { name: /^高山湖泊/ }));

    expect(screen.queryByText('已儲存')).toBeNull();
  });

  it('keeps the menus that were applied when the batch was submitted', async () => {
    const client = createFakeClient();
    renderStudio('/?batch=alpine-lake&step=settings', client);

    await act(() => client.renameMenu('menu-base', '新的基礎'));
    await act(() => client.deleteMenu('menu-weather'));

    expect(screen.getByRole('article', { name: '基礎風格' })).toBeVisible();
    const deleted = screen.getByRole('article', { name: '天氣隨機' });
    expect(within(deleted).getByText('已刪除')).toBeVisible();
  });
});
