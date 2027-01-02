import { act, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { LoraMenuContent } from '@/api/types';

import { loadedSnapshot, withSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, elapse, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const SAVE_MS = 600;

/** Calls of one operation wait until the test settles them. */
const hold = (
  client: StudioClient,
  name:
    'createMenu' | 'deleteMenu' | 'renameMenu' | 'reorderMenus' | 'rescanLoras'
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
  const settle = (error?: Error) =>
    act(async () => {
      const call = calls.shift();
      if (error) call?.reject(error);
      else call?.resolve();
    });
  return { calls, client: held, settle };
};

const recordSaves = (client: StudioClient) => {
  const saves: LoraMenuContent[] = [];
  return {
    saves,
    client: {
      ...client,
      saveMenu: async (menuId: string, content: LoraMenuContent) => {
        saves.push(content);
        await client.saveMenu(menuId, content);
      },
    },
  };
};

const clickAndSettle = async (user: User, element: HTMLElement) => {
  await user.click(element);
  await elapse(0);
};

const list = () => screen.getByRole('region', { name: '全部選單' });

const names = () =>
  within(list())
    .queryAllByRole('button', { name: /^把「.*」往前移$/ })
    .map(element => element.getAttribute('aria-label')!.slice(2, -4));

const row = (name: string) =>
  within(list()).getByRole('button', { name: new RegExp(`^${name}\\s*開啟`) });

const editor = () => screen.getByRole('region', { name: '選單內容' });

const announced = (region: HTMLElement) =>
  within(region)
    .getAllByRole('status')
    .find(element => /^已/.test(element.textContent))?.textContent;

const nameField = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: '選單名稱' });

const selectedText = () => {
  const { selectionEnd, selectionStart, value } = nameField();
  return value.slice(selectionStart ?? 0, selectionEnd ?? 0);
};

const loras = () =>
  within(screen.getByRole('list', { name: '項目' }))
    .getAllByRole('switch')
    .map(element => element.getAttribute('aria-label')!.slice(3));

const option = (name: RegExp | string) => screen.getByRole('option', { name });

const search = () => screen.getByRole('combobox', { name: '搜尋 LoRA' });

const answer = (user: User, name: string) =>
  clickAndSettle(
    user,
    within(screen.getByRole('alertdialog')).getByRole('button', { name })
  );

const weight = (lora: string) =>
  screen.getByRole('spinbutton', { name: `${lora} 的權重` });

const slider = (lora: string) =>
  screen.getByRole('slider', { name: `${lora} 的權重滑桿` });

describe('menus', () => {
  it('opens a new menu with its name ready to be typed over', async () => {
    const user = renderStudio('/loras');

    await clickAndSettle(user, button('新增選單'));
    expect(nameField()).toHaveFocus();
    expect(selectedText()).toBe('新選單');
    expect(screen.getByRole('spinbutton', { name: '抽選數量' })).toHaveValue(0);

    await user.keyboard('晨霧{Enter}');
    await elapse(0);
    expect(names()).toContain('晨霧');
  });

  it('opens a copy with its name ready to be typed over', async () => {
    const user = renderStudio('/loras?menu=menu-weather');

    await clickAndSettle(user, button('複製'));

    expect(names().slice(1, 3)).toEqual(['天氣隨機', '天氣隨機 複本']);
    expect(nameField()).toHaveFocus();
    expect(selectedText()).toBe('天氣隨機 複本');
    expect(loras()).toContain('mist-layer');
  });

  it('stays on the screen that the user went to while a menu was created', async () => {
    const { client, settle } = hold(createFakeClient(), 'createMenu');
    const user = renderStudio('/loras?batch=lake-valley', client);

    await user.click(button('新增選單'));
    await user.click(screen.getByRole('link', { name: '回到「湖泊與山谷」' }));
    await settle();

    expect(window.location.pathname).toBe('/');
  });

  it('refuses a blank name, and says why', async () => {
    const user = renderStudio('/loras');

    await user.clear(nameField());
    await user.type(nameField(), '   ');
    await user.tab();

    expect(screen.getByText(/^名稱不能是空白/)).toBeVisible();
    expect(nameField()).toHaveAttribute('aria-invalid', 'true');
    expect(names()[0]).toBe('基礎風格');

    await user.click(nameField());
    await user.keyboard('{Escape}');
    expect(nameField()).toHaveValue('基礎風格');
    expect(nameField()).toHaveAttribute('aria-invalid', 'false');
  });

  it('saves a name when the user opens another menu', async () => {
    const user = renderStudio('/loras');

    await user.clear(nameField());
    await user.type(nameField(), '水彩');
    await clickAndSettle(user, row('夜色'));

    expect(nameField()).toHaveValue('夜色');
    expect(names()[0]).toBe('水彩');
  });

  it('does not save a name while a Chinese word is being composed', async () => {
    renderStudio('/loras');

    fireEvent.change(nameField(), { target: { value: '水ㄘㄞ' } });
    fireEvent.keyDown(nameField(), { key: 'Enter', isComposing: true });
    await elapse(0);

    expect(names()[0]).toBe('基礎風格');
  });

  it('keeps the typed name when the server refuses it', async () => {
    const { client, settle } = hold(createFakeClient(), 'renameMenu');
    const user = renderStudio('/loras', client);

    await user.clear(nameField());
    await user.type(nameField(), '水彩{Enter}');
    await settle(new Error('磁碟已滿'));

    expect(screen.getByText(/沒有改名.*磁碟已滿/)).toBeVisible();
    expect(nameField()).toHaveValue('水彩');
  });

  it('reports a failed rename after the user left the menu', async () => {
    const { client, settle } = hold(createFakeClient(), 'renameMenu');
    const user = renderStudio('/loras', client);

    await user.clear(nameField());
    await user.type(nameField(), '水彩');
    await user.click(row('夜色'));
    await settle(new Error('磁碟已滿'));
    await elapse(0);

    expect(nameField()).toHaveValue('夜色');
    expect(
      screen.getByText('沒有改名，選單仍叫「基礎風格」：磁碟已滿')
    ).toBeVisible();
  });

  it('accepts no typing that a new menu would throw away', async () => {
    const { client, settle } = hold(createFakeClient(), 'createMenu');
    const user = renderStudio('/loras', client);

    await user.click(button('新增選單'));
    expect(nameField()).toHaveAttribute('readonly');
    await settle();

    expect(nameField()).toHaveValue('新選單');
    expect(nameField()).not.toHaveAttribute('readonly');
  });

  it('moves a menu with the click that also ends a rename', async () => {
    const { client, settle } = hold(createFakeClient(), 'renameMenu');
    const user = renderStudio('/loras', client);

    await user.clear(nameField());
    await user.type(nameField(), '水彩');
    await clickAndSettle(user, button('把「夜色」往前移'));
    expect(names()[2]).toBe('夜色');

    await settle();
    expect(names()[0]).toBe('水彩');
  });

  it('waits for one move before it allows the next, and keeps the focus', async () => {
    const { calls, client, settle } = hold(createFakeClient(), 'reorderMenus');
    const user = renderStudio('/loras', client);

    await user.click(button('把「基礎風格」往後移'));
    await user.click(button('把「基礎風格」往後移'));
    expect(calls).toHaveLength(1);
    expect(button('把「夜色」往前移')).toBeDisabled();
    expect(names()[0]).toBe('基礎風格');
    expect(screen.queryByText(/^已移到/)).toBeNull();

    await settle();
    expect(names().slice(0, 2)).toEqual(['天氣隨機', '基礎風格']);
    expect(announced(list())).toBe('已移到第 2 項');
    expect(nameField()).toHaveValue('基礎風格');
    expect(button('把「基礎風格」往後移')).toHaveFocus();

    await user.keyboard('{Enter}');
    await settle();
    expect(names()[2]).toBe('基礎風格');
  });

  it('moves the focus to the other arrow at the end of the list', async () => {
    const user = renderStudio('/loras');

    await clickAndSettle(user, button('把「天氣隨機」往前移'));

    expect(names()[0]).toBe('天氣隨機');
    expect(button('把「天氣隨機」往後移')).toHaveFocus();
  });

  it('leaves the focus where the user went during a move', async () => {
    const { client, settle } = hold(createFakeClient(), 'reorderMenus');
    const user = renderStudio('/loras', client);

    await user.click(button('把「天氣隨機」往前移'));
    await user.click(nameField());
    await settle();

    expect(nameField()).toHaveFocus();
  });
});

describe('deleting a menu', () => {
  it('names the batches that apply it, and keeps it when the user goes back', async () => {
    const user = renderStudio('/loras?batch=lake-valley&menu=menu-night');
    await user.click(screen.getByRole('switch', { name: '套用「夜色」' }));

    await user.click(button('刪除'));
    const dialog = screen.getByRole('alertdialog', { name: '刪除「夜色」？' });
    // The batch is not saved yet. 「高山湖泊」 keeps the menus that it stored.
    expect(dialog).toHaveTextContent('「湖泊與山谷」會取消套用');
    expect(dialog).not.toHaveTextContent('高山湖泊');
    await answer(user, '返回');

    expect(names()).toContain('夜色');
    expect(button('刪除')).toHaveFocus();
  });

  it('names a batch that still writes prompts', async () => {
    const batches = [
      seedBatch('mist', '霧中梯田', '2026-12-31T00:00:00Z', {
        kind: 'prompting',
        regeneratingId: null,
      }),
    ];
    const user = renderStudio('/loras', createFakeClient({ batches }));

    await user.click(button('刪除'));

    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      '「霧中梯田」會取消套用'
    );
  });

  it('says when no batch applies the menu', async () => {
    const user = renderStudio('/loras?menu=menu-empty');

    await user.click(button('刪除'));

    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      '沒有編輯中或待確認的批次套用它'
    );
  });

  it('keeps the menu open when the server refuses', async () => {
    const { client, settle } = hold(createFakeClient(), 'deleteMenu');
    const user = renderStudio('/loras?menu=menu-night', client);

    await user.click(button('刪除'));
    await answer(user, '刪除');
    await settle(new Error('磁碟已滿'));
    await elapse(0);

    expect(screen.getByText('磁碟已滿')).toBeVisible();
    expect(nameField()).toHaveValue('夜色');
    expect(button('刪除')).toBeEnabled();
  });

  it('drops the unsaved edits of the menu', async () => {
    const { client, saves } = recordSaves(createFakeClient({ batches: [] }));
    const user = renderStudio('/loras?menu=menu-night', client);

    await user.click(screen.getByRole('switch', { name: '開啟 star-field' }));
    expect(screen.getByText('儲存中')).toBeVisible();
    await user.click(button('刪除'));
    await answer(user, '刪除');
    expect(screen.getByText('已儲存')).toBeVisible();
    await elapse(SAVE_MS);

    expect(saves).toEqual([]);
    expect(screen.getByText('已儲存')).toBeVisible();
    expect(names()).not.toContain('夜色');
  });

  it('stays on the menu that the user opened during a slow delete', async () => {
    const { client, settle } = hold(createFakeClient(), 'deleteMenu');
    const user = renderStudio('/loras?menu=menu-weather', client);

    await user.click(button('刪除'));
    await answer(user, '刪除');
    await user.click(row('還沒整理'));
    await settle();

    expect(names()).not.toContain('天氣隨機');
    expect(nameField()).toHaveValue('還沒整理');
  });

  it('shortens a long list of batches', async () => {
    const batches = Array.from({ length: 7 }, (_, index) =>
      seedBatch(`b${index}`, `批次${index}`, '2026-12-31T00:00:00Z', {
        kind: 'draft',
      })
    );
    const user = renderStudio('/loras', createFakeClient({ batches }));

    await user.click(button('刪除'));

    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      '「批次4」等 7 個批次會取消套用'
    );
  });

  it.each([
    ['menu-weather', '構圖輔助'],
    ['menu-empty', '夜色'],
  ])('opens the neighbour of %s', async (menuId, neighbour) => {
    const user = renderStudio(`/loras?menu=${menuId}`);

    await user.click(button('刪除'));
    await answer(user, '刪除');

    expect(names()).toHaveLength(4);
    expect(nameField()).toHaveValue(neighbour);
    expect(row(neighbour)).toHaveFocus();
  });

  it('leads to a new menu after the last one', async () => {
    const client = createFakeClient();
    for (const { id } of loadedSnapshot(client).menus.slice(1)) {
      await client.deleteMenu(id);
    }
    const user = renderStudio('/loras', client);

    await user.click(button('刪除'));
    await answer(user, '刪除');

    expect(names()).toEqual([]);
    expect(button('新增選單')).toHaveFocus();
  });
});

describe('items', () => {
  it('adds several LoRAs to a new menu and saves them', async () => {
    const { client, saves } = recordSaves(createFakeClient({ batches: [] }));
    const user = renderStudio('/loras', client);
    await clickAndSettle(user, button('新增選單'));

    await user.click(button('加入 LoRA'));
    await user.type(search(), 'moon');
    await user.keyboard('{Enter}');
    await user.clear(search());
    await user.type(search(), 'river');
    await user.click(option('river-stone'));
    await clickAndSettle(user, button('加入 2 個'));

    expect(loras()).toEqual(['moon-glow', 'river-stone']);
    expect(announced(editor())).toBe('已加入 2 個 LoRA');
    expect(button('加入 LoRA')).toHaveFocus();
    await elapse(SAVE_MS);
    expect(saves.at(-1)?.items).toEqual([
      expect.objectContaining({ lora: 'moon-glow', enabled: true, weight: 1 }),
      expect.objectContaining({
        lora: 'river-stone',
        enabled: true,
        weight: 1,
      }),
    ]);
  });

  it('tells equal names apart by folder, and finds them by folder', async () => {
    const client = withSnapshot(createFakeClient(), {
      loras: ['coast/dawn', 'forest/dawn', 'forest\\deep\\moss'],
    });
    const user = renderStudio('/loras', client);

    await user.click(button('加入 LoRA'));
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await user.type(search(), 'dawn forest');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(option(/forest\/\s*dawn/)).toBeVisible();

    await user.clear(search());
    await user.type(search(), 'forest/deep');
    expect(option(/moss/)).toBeVisible();
    await user.clear(search());
    await user.type(search(), 'forest\\dawn');
    expect(option(/forest\/\s*dawn/)).toBeVisible();
  });

  it('marks a LoRA that the menu has, and can add it again', async () => {
    const user = renderStudio('/loras');

    await user.click(button('加入 LoRA'));
    expect(option('blue-hour')).not.toHaveTextContent('已在選單');
    expect(option(/^ink-wash/)).toHaveTextContent('已在選單');
    await user.click(option(/^ink-wash/));
    await clickAndSettle(user, button('加入 1 個'));
    expect(loras()).toContain('ink-wash（第 2 個）');

    await user.click(button('移除 ink-wash（第 2 個）'));
    expect(loras().filter(lora => lora.startsWith('ink-wash'))).toEqual([
      'ink-wash',
    ]);
  });

  it('forgets the choice when the dialog is closed', async () => {
    const user = renderStudio('/loras');

    await user.click(button('加入 LoRA'));
    await user.click(option('blue-hour'));
    expect(option('blue-hour')).toBeChecked();
    await user.click(button('返回'));
    await user.click(button('加入 LoRA'));

    expect(option('blue-hour')).not.toBeChecked();
    expect(button('加入')).toBeDisabled();
  });

  it('moves, removes and turns off items, and keeps a useful focus', async () => {
    const user = renderStudio('/loras');

    await user.click(button('把 ink-wash 往後移'));
    await user.keyboard('{Enter}');
    expect(loras()).toEqual([
      'film-grain',
      'soft-light',
      'ink-wash',
      'paper-texture',
    ]);
    expect(button('把 ink-wash 往後移')).toHaveFocus();
    expect(announced(editor())).toBe('已移到第 3 項');

    await user.click(button('移除 soft-light'));
    expect(loras()).not.toContain('soft-light');
    expect(button('移除 ink-wash')).toHaveFocus();
    await user.click(button('移除 paper-texture'));
    expect(button('移除 ink-wash')).toHaveFocus();

    const ink = screen.getByRole('switch', { name: '開啟 ink-wash' });
    await user.click(ink);
    expect(ink).not.toBeChecked();
    expect(row('基礎風格')).toHaveTextContent('開啟 1 項');
  });

  it('keeps the slider and the number of a weight together', async () => {
    const user = renderStudio('/loras');

    await user.clear(weight('ink-wash'));
    await user.type(weight('ink-wash'), '1.2');
    expect(slider('ink-wash')).toHaveAttribute('aria-valuenow', '1.2');

    act(() => slider('ink-wash').focus());
    await user.keyboard('{ArrowRight}');
    expect(weight('ink-wash')).toHaveValue(1.25);

    await user.clear(weight('ink-wash'));
    await user.type(weight('ink-wash'), '3');
    expect(weight('ink-wash')).toHaveValue(3);
    expect(slider('ink-wash')).toHaveAttribute('aria-valuenow', '2');
  });

  it('says what a missing file means, on and off', async () => {
    const user = renderStudio('/loras?menu=menu-composition');

    expect(row('構圖輔助')).toHaveTextContent('1 項缺少檔案');
    expect(screen.getByText('缺少檔案，不會被抽中')).toBeVisible();
    await user.click(screen.getByRole('switch', { name: '開啟 old-canvas' }));

    expect(screen.getByText('缺少檔案，套用的批次不能開始生圖')).toBeVisible();
  });
});

describe('draw settings', () => {
  it('explains the values, and warns when there are too few candidates', async () => {
    const user = renderStudio('/loras');
    const count = screen.getByRole('spinbutton', { name: '抽選數量' });
    expect(screen.getByText(/只套用開啟的項目/)).toHaveTextContent(
      '目前有 2 個'
    );

    await user.clear(count);
    await user.type(count, '2');
    expect(
      screen.getByText(/每張圖從 2 個候選抽 2 個.*0\.8 到 1\.2/)
    ).toBeVisible();
    expect(screen.queryByText(/抽選數量比候選多/)).toBeNull();

    await user.clear(count);
    await user.type(count, '3');
    expect(
      screen.getByText('抽選數量比候選多，每張圖會套用全部 2 個候選。')
    ).toBeVisible();

    await user.click(screen.getByRole('switch', { name: '開啟 soft-light' }));
    await user.click(
      screen.getByRole('switch', { name: '開啟 paper-texture' })
    );
    expect(screen.getByText(/^沒有候選/)).toBeVisible();
  });

  it('saves every setting', async () => {
    const { client, saves } = recordSaves(createFakeClient());
    const user = renderStudio('/loras', client);
    const fill = async (name: string, value: string) => {
      const field = screen.getByRole('spinbutton', { name });
      await user.clear(field);
      await user.type(field, value);
    };

    await fill('抽選數量', '1');
    await fill('權重倍率下限', '-0.5');
    await fill('權重倍率上限', '1.5');
    await user.click(screen.getByRole('combobox', { name: '候選範圍' }));
    await user.click(option('這份選單與排在它前面的選單'));
    await elapse(SAVE_MS);

    expect(saves.at(-1)?.draw).toEqual({
      count: 1,
      minMultiplier: -0.5,
      maxMultiplier: 1.5,
      scope: 'ownAndPrevious',
    });
  });
});

describe('rescanning', () => {
  it('shows the progress, the result, and the new file', async () => {
    const { calls, client, settle } = hold(createFakeClient(), 'rescanLoras');
    const user = renderStudio('/loras', client);

    await user.click(button('重新掃描'));
    await user.click(button('重新掃描'));
    expect(screen.getByText('正在掃描 LoRA 資料夾…')).toBeVisible();
    expect(calls).toHaveLength(1);
    await user.click(row('夜色'));
    expect(row('夜色')).toHaveTextContent('1 項缺少檔案');
    await settle();

    expect(row('夜色')).not.toHaveTextContent('缺少檔案');
    expect(
      screen.getByText('掃描完成，新增 1 個，共 18 個 LoRA。')
    ).toBeVisible();
    await user.click(button('加入 LoRA'));
    expect(option(/^aurora-veil/)).toBeVisible();
  });

  it('says why it failed', async () => {
    const { client, settle } = hold(createFakeClient(), 'rescanLoras');
    const user = renderStudio('/loras', client);

    await user.click(button('重新掃描'));
    await settle(new Error('讀不到資料夾'));

    expect(screen.getByText('沒有掃描完成：讀不到資料夾')).toBeVisible();
  });
});

describe('an invalid number', () => {
  it('stays with the reason, is not saved, and goes away with the menu', async () => {
    const { client, saves } = recordSaves(createFakeClient());
    const user = renderStudio('/loras', client);

    await user.clear(weight('ink-wash'));
    await user.tab();
    await user.clear(screen.getByRole('spinbutton', { name: '抽選數量' }));
    await user.tab();
    await elapse(SAVE_MS);

    expect(weight('ink-wash')).toHaveAccessibleDescription(
      '權重要是 -10 到 10 之間的數字。'
    );
    expect(weight('ink-wash')).toHaveValue(null);
    expect(screen.getByText('抽選數量要是 0 以上的整數。')).toBeVisible();
    expect(saves).toEqual([]);

    await user.click(row('構圖輔助'));
    await user.click(row('基礎風格'));
    expect(weight('ink-wash')).toHaveValue(0.8);
  });

  it.each([
    ['ink-wash 的權重', '權重'],
    ['權重倍率下限', '權重倍率下限'],
    ['權重倍率上限', '權重倍率上限'],
  ])('is every number outside of -10 to 10 in "%s"', async (name, label) => {
    const user = renderStudio('/loras');
    const field = screen.getByRole('spinbutton', { name });

    for (const text of ['-10.5', '10.5']) {
      await user.clear(field);
      await user.type(field, text);
      await user.tab();
      expect(field).toHaveAccessibleDescription(
        `${label}要是 -10 到 10 之間的數字。`
      );
    }
  });

  it('gives way to the slider', async () => {
    const user = renderStudio('/loras');
    await user.clear(weight('ink-wash'));

    act(() => slider('ink-wash').focus());
    await user.keyboard('{ArrowRight}');

    expect(weight('ink-wash')).toHaveValue(0.85);
    expect(weight('ink-wash')).toHaveAttribute('aria-invalid', 'false');
  });

  it('gives way to the slider also when that reaches 0', async () => {
    const user = renderStudio('/loras');
    await user.clear(weight('ink-wash'));
    await user.type(weight('ink-wash'), '0.05');
    await user.tab();
    await user.clear(weight('ink-wash'));
    await user.tab();
    expect(screen.getByText('權重要是 -10 到 10 之間的數字。')).toBeVisible();

    act(() => slider('ink-wash').focus());
    await user.keyboard('{ArrowLeft}');

    expect(weight('ink-wash')).toHaveValue(0);
    expect(screen.queryByText('權重要是 -10 到 10 之間的數字。')).toBeNull();
  });
});
