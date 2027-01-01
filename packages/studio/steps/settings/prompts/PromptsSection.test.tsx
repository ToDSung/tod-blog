import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { Batch, BatchSettings } from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const CHECK_MS = 300;

const batchWith = (
  settings: Partial<BatchSettings>,
  status: Batch['status'] = { kind: 'draft' },
  prompts = 0
) =>
  createFakeClient({
    batches: [
      seedBatch('mine', '我的批次', '2026-12-31T00:00:00Z', status, {
        prompts,
        settings,
      }),
      seedBatch('other', '別的批次', '2026-12-31T00:00:00Z', { kind: 'draft' }),
    ],
  });

/** Calls of one operation wait until the test settles them, in any order. */
const hold = <
  Name extends
    'listPromptFiles' | 'previewPrompts' | 'readPromptFile' | 'uploadReference',
>(
  client: StudioClient,
  name: Name
) => {
  const calls: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const held: StudioClient = {
    ...client,
    [name]: (...args: unknown[]) =>
      new Promise((resolve, reject) => {
        const original = client[name] as (...rest: unknown[]) => unknown;
        calls.push({ resolve: () => resolve(original(...args)), reject });
      }),
  };
  const settle = (index: number, error?: Error) =>
    act(async () => {
      if (error) calls[index].reject(error);
      else calls[index].resolve();
    });
  return { calls, client: held, settle };
};

/** The screen hears about changes late, so a result can arrive before the lock shows. */
const withLateScreen = (client: StudioClient): StudioClient => ({
  ...client,
  subscribe: listener => client.subscribe(() => void setTimeout(listener, 50)),
});

const settingsOf = (client: StudioClient, batchId = 'mine') =>
  loadedSnapshot(client).batches.find(({ id }) => id === batchId)!.settings;

const statusOf = (client: StudioClient) =>
  loadedSnapshot(client).batches.find(({ id }) => id === 'mine')!.status.kind;

const userPrompt = () =>
  screen.getByRole<HTMLTextAreaElement>('textbox', { name: '使用者提示詞' });

const systemPrompt = () => screen.getByRole('textbox', { name: '系統提示詞' });

const fill = async (user: User, field: HTMLElement, text: string) => {
  await user.clear(field);
  await user.click(field);
  await user.paste(text);
};

const chooseTemplate = async (user: User, label: string, name: string) => {
  await user.click(screen.getByRole('combobox', { name: `${label}的範本` }));
  await user.click(screen.getByRole('option', { name }));
};

/** The fake client answers at once, but only after the click has ended. */
const clickAndSettle = async (user: User, element: HTMLElement) => {
  await user.click(element);
  await elapse(0);
};

const answerWarning = (user: User, name: string) =>
  clickAndSettle(
    user,
    within(screen.getByRole('alertdialog')).getByRole('button', { name })
  );

const openFiles = (user: User) => clickAndSettle(user, button('從文字檔載入'));

const upload = async (user: User, file: File) => {
  await user.upload(screen.getByLabelText('上傳 PNG、JPEG 或 WebP'), file);
  await elapse(0);
};

const png = () => new File(['x'], 'shore.png', { type: 'image/png' });

const submitButton = () =>
  screen.getByRole('button', { name: '產生提示詞', hidden: true });

const expansions = () =>
  within(screen.getByRole('region', { name: '展開結果' }))
    .getAllByRole('listitem')
    .map(({ textContent }) => textContent);

describe('templates', () => {
  it('puts a template in the field, and asks first when the text was typed', async () => {
    const user = renderStudio('/', batchWith({ userPrompt: '' }));

    await chooseTemplate(user, '使用者提示詞', '湖泊四季');
    const template = '同一座湖泊在不同季節的樣子，每則一個季節。';
    expect(userPrompt()).toHaveValue(template);

    await fill(user, userPrompt(), '自己寫的主題');
    await chooseTemplate(user, '使用者提示詞', '湖泊四季');
    await answerWarning(user, '返回');
    expect(userPrompt()).toHaveValue('自己寫的主題');

    await chooseTemplate(user, '使用者提示詞', '湖泊四季');
    await answerWarning(user, '取代');
    expect(userPrompt()).toHaveValue(template);
  });

  it('switches between system templates without a warning', async () => {
    const user = renderStudio('/', batchWith({}));

    await chooseTemplate(user, '系統提示詞', '短句風格');

    expect(systemPrompt()).toHaveValue(
      '把主題改寫成一句不超過 30 字的生圖提示詞。'
    );
    expect(userPrompt()).not.toHaveValue(
      '把主題改寫成一句不超過 30 字的生圖提示詞。'
    );
  });

  it('asks before it replaces a typed system prompt, and then focuses it', async () => {
    const user = renderStudio('/', batchWith({ systemPrompt: '自己寫的規則' }));

    await chooseTemplate(user, '系統提示詞', '短句風格');
    await answerWarning(user, '返回');
    expect(systemPrompt()).toHaveValue('自己寫的規則');
    expect(systemPrompt()).toHaveFocus();

    await chooseTemplate(user, '系統提示詞', '短句風格');
    await answerWarning(user, '取代');
    expect(systemPrompt()).toHaveValue(
      '把主題改寫成一句不超過 30 字的生圖提示詞。'
    );
    expect(systemPrompt()).toHaveFocus();
  });

  it('keeps the warning open when the template is chosen with Enter', async () => {
    const user = renderStudio('/', batchWith({ userPrompt: '自己寫的主題' }));

    screen.getByRole('combobox', { name: '使用者提示詞的範本' }).focus();
    await user.keyboard('{Enter}');
    await elapse(0);
    await user.keyboard('{Enter}');

    expect(screen.getByRole('alertdialog')).toBeVisible();
  });

  it('saves the text on screen under a new name', async () => {
    const user = renderStudio('/', batchWith({}));
    await fill(user, userPrompt(), '雪地裡的小屋');

    await user.click(button('把使用者提示詞存成範本'));
    // A system template has this name, which is not a conflict.
    await user.type(
      screen.getByRole('textbox', { name: '範本名稱' }),
      '風景描述'
    );
    await clickAndSettle(user, button('儲存'));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.clear(userPrompt());
    await chooseTemplate(user, '使用者提示詞', '風景描述');
    expect(userPrompt()).toHaveValue('雪地裡的小屋');
  });

  it('asks before it replaces a template, and keeps the name on the way back', async () => {
    const client = batchWith({ userPrompt: '雪地裡的小屋' });
    const user = renderStudio('/', client);
    const savedText = () =>
      loadedSnapshot(client).templates.find(({ name }) => name === '湖泊四季')
        ?.text;
    const before = savedText();

    await user.click(button('把使用者提示詞存成範本'));
    await user.type(
      screen.getByRole('textbox', { name: '範本名稱' }),
      ' 湖泊四季 {Enter}'
    );
    await answerWarning(user, '返回');
    expect(savedText()).toBe(before);
    expect(screen.getByRole('textbox', { name: '範本名稱' })).toHaveValue(
      ' 湖泊四季 '
    );

    await clickAndSettle(user, button('儲存'));
    await answerWarning(user, '取代');
    expect(savedText()).toBe('雪地裡的小屋');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses a name of spaces only, until it changes', async () => {
    const client = batchWith({});
    const before = loadedSnapshot(client).templates;
    const user = renderStudio('/', client);
    const nameField = () => screen.getByRole('textbox', { name: '範本名稱' });

    await user.click(button('把使用者提示詞存成範本'));
    await user.type(nameField(), '  {Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('名稱不能只有空白。');
    expect(loadedSnapshot(client).templates).toBe(before);

    await user.type(nameField(), '小屋');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['{Escape}', '小屋{Enter}'])(
    'returns the focus to the save button after %s',
    async keys => {
      const user = renderStudio('/', batchWith({}));

      await user.click(button('把使用者提示詞存成範本'));
      await user.keyboard(keys);
      await elapse(0);

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(button('把使用者提示詞存成範本')).toHaveFocus();
    }
  );

  it('shows why a template was not saved, and keeps the name', async () => {
    const user = renderStudio('/', {
      ...batchWith({}),
      saveTemplate: () => Promise.reject(new Error('磁碟已滿')),
    });

    await user.click(button('把使用者提示詞存成範本'));
    await user.type(
      screen.getByRole('textbox', { name: '範本名稱' }),
      '小屋{Enter}'
    );

    expect(await screen.findByText('磁碟已滿')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '範本名稱' })).toHaveValue(
      '小屋'
    );
  });
});

describe('text files', () => {
  const LAKE = '清晨的湖泊，岸邊有倒木。';

  it('loads a file, and asks first only when the text was typed', async () => {
    const user = renderStudio('/', batchWith({ userPrompt: '自己寫的主題' }));

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    await answerWarning(user, '返回');
    expect(userPrompt()).toHaveValue('自己寫的主題');

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    await answerWarning(user, '取代');
    expect(userPrompt()).toHaveValue(LAKE);

    await openFiles(user);
    await clickAndSettle(user, button('valley-notes.txt'));
    expect(userPrompt()).toHaveValue('寬闊的谷地，遠處有雪峰。');
  });

  it('places a syntax error correctly in a file with Windows line breaks', async () => {
    const user = renderStudio('/', {
      ...batchWith({ dynamicPrompts: true, userPrompt: '' }),
      readPromptFile: async () => '第一行\r\n第二行\r第三行\r\n湖面 {初雪',
    });

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    await elapse(CHECK_MS);
    await user.click(button('移到錯誤位置'));

    const { selectionStart, value } = userPrompt();
    expect(value[selectionStart]).toBe('{');
    expect(document.querySelector('mark')?.previousSibling?.textContent).toBe(
      value.slice(0, selectionStart)
    );
    expect(screen.getByRole('alert')).toHaveTextContent('第 16 個字');
  });

  it('shows the loading, failed and empty states of the list', async () => {
    const { client, settle } = hold(
      { ...batchWith({}), listPromptFiles: async () => [] },
      'listPromptFiles'
    );
    const user = renderStudio('/', client);

    await openFiles(user);
    expect(screen.getByText('正在讀取檔案清單…')).toBeVisible();
    await settle(0, new Error('資料夾不存在'));
    expect(screen.getByRole('alert')).toHaveTextContent('資料夾不存在');

    await user.click(button('再試一次'));
    await settle(1);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('設定檔指定的資料夾裡沒有文字檔。')).toBeVisible();
  });

  it('blocks the submit button while a file loads, and shows why it failed', async () => {
    const { client, settle } = hold(
      batchWith({ userPrompt: '' }),
      'readPromptFile'
    );
    const user = renderStudio('/', client);

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    expect(screen.getByText('正在載入「lake-notes.txt」…')).toBeVisible();
    expect(submitButton()).toBeDisabled();

    await settle(0, new Error('檔案已經移走'));
    expect(screen.getByRole('alert')).toHaveTextContent('檔案已經移走');
    expect(userPrompt).toThrow();
    await clickAndSettle(user, button('lake-notes.txt'));
    await settle(1);
    expect(userPrompt()).toHaveValue(LAKE);
    expect(submitButton()).toBeEnabled();
  });

  it('drops the file when the user closes the dialog first', async () => {
    const { client, settle } = hold(
      batchWith({ userPrompt: '' }),
      'readPromptFile'
    );
    const user = renderStudio('/', client);

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    await user.click(button('返回'));
    expect(submitButton()).toBeEnabled();
    await settle(0);

    expect(userPrompt()).toHaveValue('');
  });

  it('drops the file when the batch is locked meanwhile', async () => {
    const fake = batchWith({ userPrompt: '' });
    const { client, settle } = hold(withLateScreen(fake), 'readPromptFile');
    const user = renderStudio('/', client);

    await openFiles(user);
    await clickAndSettle(user, button('lake-notes.txt'));
    await act(() => fake.submitBatch('mine', 'prompts'));
    await settle(0);
    await elapse(1000);

    expect(screen.queryByText(/還沒儲存的修改已捨棄/)).toBeNull();
    expect(settingsOf(fake).userPrompt).toBe('');
  });
});

describe('reference image', () => {
  it('uploads, blocks the submit button meanwhile, and stores the reference', async () => {
    const { client, settle } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    expect(screen.getByText('正在上傳…')).toBeVisible();
    expect(screen.getByText('shore.png')).toBeVisible();
    expect(submitButton()).toBeDisabled();

    await settle(0);
    expect(screen.queryByText('正在上傳…')).toBeNull();
    expect(button('移除參考圖')).toBeVisible();
    await user.click(submitButton());
    expect(settingsOf(client).reference?.fileName).toBe('shore.png');
    expect(statusOf(client)).not.toBe('draft');
  });

  it('shows the picture also to direct use, which cannot change it', async () => {
    const client = batchWith({
      reference: { id: 'reference-1', fileName: 'shore.png' },
    });
    const user = renderStudio('/', client);
    const src = () =>
      button('放大參考圖').querySelector('img')!.getAttribute('src');
    expect(src()).toBe(client.referenceUrl('reference-1'));

    await user.click(screen.getByRole('radio', { name: '直接使用' }));

    expect(src()).toBe(client.referenceUrl('reference-1'));
    expect(screen.getByText('shore.png')).toBeVisible();
    expect(screen.queryByRole('button', { name: '移除參考圖' })).toBeNull();
  });

  it('does not block direct use, which has no picture', async () => {
    const { client } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    expect(button('開始生圖')).toBeEnabled();
    await user.click(screen.getByRole('radio', { name: '由 Qwen4 產生' }));
    expect(submitButton()).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    await clickAndSettle(user, button('開始生圖'));
    expect(statusOf(client)).not.toBe('draft');
  });

  it('announces the progress in regions that were there before', async () => {
    const { client } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);
    const regions = screen.getAllByRole('status');

    await upload(user, png());

    expect(regions).toContain(screen.getByText('正在上傳…'));
    expect(regions).toContain(
      screen.getByText('正在上傳參考圖，完成後才能送出。')
    );
  });

  it('rejects other file types without an upload', async () => {
    const { calls, client } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, new File(['x'], 'shore.gif', { type: 'image/gif' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      '沒有上傳「shore.gif」：參考圖只接受 PNG、JPEG 或 WebP。'
    );
    expect(calls).toHaveLength(0);
    expect(submitButton()).toBeEnabled();
  });

  it('shows why the server rejected a file, until the next one', async () => {
    const { client, settle } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    await settle(0, new Error('檔案已損壞'));
    expect(screen.getByRole('alert')).toHaveTextContent('檔案已損壞');
    expect(submitButton()).toBeEnabled();

    await upload(user, png());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('can be cancelled', async () => {
    const { client, settle } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    await user.click(button('取消上傳'));
    expect(submitButton()).toBeEnabled();
    await settle(0);

    expect(screen.queryByText('shore.png')).toBeNull();
  });

  const DROPPED = '參考圖還沒上傳完就離開了設定，沒有加入批次。';

  it('lands in no batch when the user opens another one, and says so', async () => {
    const { client, settle } = hold(batchWith({}), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    await clickAndSettle(
      user,
      screen.getByRole('button', { name: /^別的批次/ })
    );
    expect(screen.getByText(DROPPED)).toBeVisible();
    await settle(0);
    await elapse(1000);

    expect(screen.queryByText('shore.png')).toBeNull();
    expect(settingsOf(client).reference).toBeNull();
    expect(settingsOf(client, 'other').reference).toBeNull();
  });

  it('does not land in a batch that was locked meanwhile', async () => {
    const fake = batchWith({});
    const { client, settle } = hold(withLateScreen(fake), 'uploadReference');
    const user = renderStudio('/', client);

    await upload(user, png());
    await act(() => fake.submitBatch('mine', 'prompts'));
    await settle(0);
    await elapse(1000);

    expect(screen.getByText(DROPPED)).toBeVisible();
    expect(screen.queryByText(/還沒儲存的修改已捨棄/)).toBeNull();
    expect(settingsOf(fake).reference).toBeNull();
  });
});

describe('dynamic prompts', () => {
  const dynamicSwitch = () =>
    screen.getByRole('switch', { name: '動態提示詞' });

  it('is off in a new batch, and then sends any text unchecked', async () => {
    const { calls, client } = hold(createFakeClient(), 'previewPrompts');
    const user = renderStudio('/', client);
    await user.click(button('新批次'));
    expect(dynamicSwitch()).not.toBeChecked();

    await fill(user, userPrompt(), '湖面 {沒有收尾 __');
    await elapse(CHECK_MS);
    await user.click(submitButton());

    expect(calls).toHaveLength(0);
    expect(currentStep()).toBe('確認提示詞');
    expect(loadedSnapshot(client).batches[0].settings.userPrompt).toBe(
      '湖面 {沒有收尾 __'
    );
  });

  it('marks a syntax error in the prompt, and blocks submitting until it is fixed', async () => {
    const user = renderStudio('/', batchWith({ dynamicPrompts: true }));
    const before = '湖面與遠山。\n'.repeat(40);

    await fill(user, userPrompt(), `${before}{初雪|晨霧`);
    await elapse(CHECK_MS);

    expect(screen.getByRole('alert')).toHaveTextContent(
      `第 ${before.length + 1} 個字：左大括號沒有對應的右大括號。`
    );
    const mark = document.querySelector('mark');
    expect(mark).toHaveTextContent('{');
    expect(mark?.previousSibling?.textContent).toBe(before);
    expect(submitButton()).toBeDisabled();

    await user.click(button('移到錯誤位置'));
    expect(userPrompt()).toHaveFocus();
    expect(userPrompt().selectionStart).toBe(before.length);

    await fill(user, userPrompt(), '{初雪|晨霧}');
    expect(document.querySelector('mark')).toBeNull();
    expect(submitButton()).toBeDisabled();
    await elapse(CHECK_MS);
    expect(submitButton()).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('counts an emoji before the error as one character', async () => {
    const user = renderStudio(
      '/',
      batchWith({ dynamicPrompts: true, userPrompt: '湖面🌊🌊{初雪' })
    );
    await elapse(CHECK_MS);

    expect(screen.getByRole('alert')).toHaveTextContent('第 5 個字');
    await user.click(button('移到錯誤位置'));
    expect(userPrompt().selectionStart).toBe(6);
  });

  it('keeps the focus in the section when a pressed button goes away', async () => {
    const { client, settle } = hold(
      batchWith({ dynamicPrompts: true, userPrompt: '{初雪' }),
      'previewPrompts'
    );
    const user = renderStudio('/', client);
    await elapse(CHECK_MS);
    await settle(0, new Error('連線中斷'));

    button('再試一次').focus();
    await user.keyboard('{Enter}');
    expect(button('預覽 5 個展開結果')).toHaveFocus();
    await settle(1);

    button('重新檢查').focus();
    await user.keyboard('{Enter}');
    expect(userPrompt()).toHaveFocus();
  });

  it('stops blocking when the switch is turned off', async () => {
    const user = renderStudio(
      '/',
      batchWith({ dynamicPrompts: true, userPrompt: '{初雪' })
    );
    await elapse(CHECK_MS);
    expect(submitButton()).toBeDisabled();

    await user.click(dynamicSwitch());

    expect(submitButton()).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not send when the error arrives while the warning is open', async () => {
    const client = batchWith({ dynamicPrompts: true }, { kind: 'review' }, 3);
    const sent: string[] = [];
    const user = renderStudio('/?batch=mine&step=settings', {
      ...client,
      submitBatch: async batchId => void sent.push(batchId),
    });
    await elapse(CHECK_MS);

    await fill(user, userPrompt(), '{初雪');
    await user.click(button('重新產生整批'));
    await elapse(CHECK_MS);
    await answerWarning(user, '重新產生整批');

    expect(sent).toEqual([]);
    expect(button('重新產生整批')).toBeDisabled();
  });

  it('shows five expansions, and draws them again', async () => {
    const user = renderStudio(
      '/',
      batchWith({
        dynamicPrompts: true,
        userPrompt: `湖面 {${Array.from({ length: 50 }, (_, index) => `選項${index}`).join('|')}}`,
      })
    );

    await user.click(button('預覽 5 個展開結果'));
    await elapse(CHECK_MS);
    const first = expansions();
    expect(first).toHaveLength(5);
    first.forEach(text => expect(text).toMatch(/^湖面 選項\d+$/));

    await clickAndSettle(user, button('再抽一次'));
    expect(expansions()).toHaveLength(5);
    expect(expansions()).not.toEqual(first);
  });

  it('says that an old preview is out of date, and ignores a late answer', async () => {
    const { calls, client, settle } = hold(
      batchWith({ dynamicPrompts: true, userPrompt: '第一版' }),
      'previewPrompts'
    );
    const user = renderStudio('/', client);
    await user.click(button('預覽 5 個展開結果'));
    await elapse(CHECK_MS);
    await settle(0);
    expect(expansions()).toEqual(Array(5).fill('第一版'));

    await fill(user, userPrompt(), '第二版');
    expect(screen.getByText('內容已修改，正在更新預覽。')).toBeVisible();
    expect(button('再抽一次')).toBeDisabled();
    await elapse(CHECK_MS);
    await fill(user, userPrompt(), '第三版');
    await elapse(CHECK_MS);
    expect(calls).toHaveLength(3);

    await settle(2);
    expect(expansions()).toEqual(Array(5).fill('第三版'));
    await settle(1);
    expect(expansions()).toEqual(Array(5).fill('第三版'));
    expect(screen.queryByText('內容已修改，正在更新預覽。')).toBeNull();
  });

  it('updates the preview when the seed changes', async () => {
    const user = renderStudio('/', batchWith({ dynamicPrompts: true }));
    await user.click(button('預覽 5 個展開結果'));
    await elapse(CHECK_MS);

    await user.click(screen.getAllByRole('radio', { name: '固定' })[0]);
    expect(screen.getByText('內容已修改，正在更新預覽。')).toBeVisible();
    await elapse(CHECK_MS);

    expect(screen.getByText('seed 固定，所以 5 個結果都相同。')).toBeVisible();
  });

  it('keeps the drawn results when an equal seed arrives from the server', async () => {
    const fake = batchWith({ dynamicPrompts: true });
    const { calls, client, settle } = hold(
      {
        ...fake,
        saveBatch: (batchId, content) =>
          fake.saveBatch(batchId, structuredClone(content)),
      },
      'previewPrompts'
    );
    const user = renderStudio('/', client);
    await elapse(CHECK_MS);
    await settle(0);

    await fill(user, systemPrompt(), '短句');
    await elapse(2000);

    expect(screen.getByText('已儲存')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  it('does not block when the check itself fails, and can try again', async () => {
    const { client, settle } = hold(
      batchWith({ dynamicPrompts: true, userPrompt: '{初雪' }),
      'previewPrompts'
    );
    const user = renderStudio('/', client);
    await elapse(CHECK_MS);
    await settle(0, new Error('連線中斷'));
    expect(screen.getByRole('alert')).toHaveTextContent('連線中斷');
    expect(submitButton()).toBeEnabled();

    await user.click(button('再試一次'));
    await settle(1);
    expect(screen.getByRole('alert')).toHaveTextContent('第 1 個字');
    expect(submitButton()).toBeDisabled();

    await fill(user, userPrompt(), '{初雪}');
    await elapse(CHECK_MS);
    await settle(2, new Error('連線中斷'));
    expect(submitButton()).toBeEnabled();
  });
});

describe('submitting', () => {
  it('accepts a blank system prompt and names what is used instead', async () => {
    const client = batchWith({});
    const user = renderStudio('/', client);
    const note = '沒有填寫時，使用內建的系統提示詞。';
    expect(screen.queryByText(note)).toBeNull();

    await user.clear(systemPrompt());
    expect(screen.getByText(note)).toBeVisible();
    await user.click(submitButton());

    expect(settingsOf(client).systemPrompt).toBe('');
    expect(statusOf(client)).not.toBe('draft');
  });

  it('asks before direct use drops the prompts of a batch in review', async () => {
    const client = batchWith({}, { kind: 'review' }, 3);
    const user = renderStudio('/?batch=mine&step=settings', client);
    const promptCount = () => loadedSnapshot(client).batches[0].prompts.length;

    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    expect(button('確認提示詞')).toBeDisabled();
    await user.click(button('開始生圖'));
    await answerWarning(user, '返回');
    expect(statusOf(client)).toBe('review');
    expect(promptCount()).toBe(3);

    await user.click(button('開始生圖'));
    await answerWarning(user, '開始生圖');
    expect(statusOf(client)).not.toBe('review');
    expect(promptCount()).toBe(0);
  });

  it('only leaves the preview usable in a batch that cannot change', async () => {
    renderStudio(
      '/?batch=mine&step=settings',
      batchWith({ dynamicPrompts: true }, { kind: 'done' })
    );
    const section = within(screen.getByRole('region', { name: '提示詞' }));

    const enabled = (
      [
        'button',
        'combobox',
        'radio',
        'spinbutton',
        'switch',
        'textbox',
      ] as const
    )
      .flatMap(role => section.getAllByRole(role))
      .filter(element => !element.hasAttribute('disabled'));

    expect(enabled).toEqual([button('預覽 5 個展開結果')]);
    expect(
      screen.queryByRole('button', {
        name: /^(產生提示詞|重新產生整批|開始生圖)$/,
      })
    ).toBeNull();
  });
});
