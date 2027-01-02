import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { button, elapse, renderStudio } from '@/test/renderStudio';

const DRAFT = '/?batch=lake-valley';

const section = () =>
  screen.getByRole('region', { name: /^(第[一二]段的 )?LoRA 選單$/ });

const cards = () =>
  within(section())
    .queryAllByRole('article')
    .map(element => element.getAttribute('aria-label'));

const card = (name: string) => screen.getByRole('article', { name });

const menuOrder = (client: StudioClient) =>
  loadedSnapshot(client).menus.map(({ name }) => name);

const batchOf = (client: StudioClient, batchId = 'lake-valley') =>
  loadedSnapshot(client).batches.find(({ id }) => id === batchId)!;

/** A client whose `name` waits until the test lets it go on. */
const delay = (client: StudioClient, name: 'createMenu' | 'reorderMenus') => {
  let release = () => {};
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const original = client[name] as (...args: unknown[]) => Promise<unknown>;
  return {
    client: {
      ...client,
      [name]: async (...args: unknown[]) => {
        await gate;
        return original(...args);
      },
    } as StudioClient,
    release: () => act(async () => release()),
  };
};

describe('menu cards', () => {
  it('change the menu itself, for the other batches too', async () => {
    const client = createFakeClient();
    const user = renderStudio(DRAFT, client);
    expect(
      within(section()).getByText(/修改選單本身.*其他套用它/)
    ).toBeVisible();

    await user.click(button('soft-light 0.5'));
    await user.click(screen.getByRole('button', { name: /^海岸晨光/ }));
    const steps = within(
      screen.getByRole('navigation', { name: '批次的步驟' })
    );
    await user.click(steps.getByRole('button', { name: '基座' }));

    expect(button('soft-light 0.5')).toHaveAttribute('aria-pressed', 'true');
    expect(button('film-grain 0.35')).toHaveAttribute('aria-pressed', 'true');
    expect(button('paper-texture 0.4')).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('move past the next applied menu, over those that are not applied', async () => {
    const fake = createFakeClient();
    await fake.reorderMenus([
      'menu-base',
      'menu-night',
      'menu-composition',
      'menu-weather',
      'menu-empty',
    ]);
    const { client, release } = delay(fake, 'reorderMenus');
    const user = renderStudio(DRAFT, client);

    await user.click(button('把「基礎風格」往後移'));
    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
    expect(button('把「天氣隨機」往前移')).toBeDisabled();
    await release();

    expect(cards()).toEqual(['天氣隨機', '基礎風格']);
    expect(menuOrder(client)).toEqual([
      '夜色',
      '構圖輔助',
      '天氣隨機',
      '基礎風格',
      '還沒整理',
    ]);
    expect(button('把「基礎風格」往前移')).toHaveFocus();
    expect(within(section()).getByRole('status')).toHaveTextContent(
      '已移到第 2 項'
    );

    await user.keyboard('{Enter}');
    await elapse(0);
    expect(menuOrder(client).slice(2, 4)).toEqual(['基礎風格', '天氣隨機']);
  });

  it('are removed and added again without losing the focus', async () => {
    const user = renderStudio(DRAFT);

    await user.click(button('取消套用「基礎風格」'));
    expect(cards()).toEqual(['天氣隨機']);
    expect(button('套用「基礎風格」')).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
    expect(button('取消套用「基礎風格」')).toHaveFocus();
  });

  it('give every item its own name', async () => {
    const client = createFakeClient();
    const { draw, items } = loadedSnapshot(client).menus[0];
    await client.saveMenu('menu-base', {
      draw,
      items: [...items, { ...items[0], id: 'again' }],
    });
    renderStudio(DRAFT, client);

    expect(button('ink-wash 0.8')).toBeVisible();
    expect(button('ink-wash（第 2 個） 0.8')).toBeVisible();
  });

  it('give the focus to a new menu', async () => {
    const { client, release } = delay(createFakeClient(), 'createMenu');
    const user = renderStudio(DRAFT, client);

    await user.click(button('新增選單'));
    await release();

    expect(screen.getByRole('link', { name: '編輯「新選單」' })).toHaveFocus();
  });

  it('include a new menu, with the changes made while it was created', async () => {
    const { client, release } = delay(createFakeClient(), 'createMenu');
    const user = renderStudio(DRAFT, client);

    await user.click(button('新增選單'));
    await user.click(button('取消套用「基礎風格」'));
    await release();

    expect(cards()).toEqual(['天氣隨機', '新選單']);
    expect(button('套用「基礎風格」')).toHaveFocus();
  });

  it('leave out a new menu when the batch was sent meanwhile', async () => {
    const fake = createFakeClient();
    const { client, release } = delay(fake, 'createMenu');
    const user = renderStudio(DRAFT, client);

    await user.click(button('新增選單'));
    await act(() => fake.submitBatch('lake-valley', { work: 'prompts' }));
    await release();
    await elapse(1000);

    expect(batchOf(client).settings.menuIds).toEqual([
      'menu-base',
      'menu-weather',
    ]);
    expect(screen.queryByText(/修改已捨棄/)).toBeNull();
  });

  it('say what a missing file means, on and off', async () => {
    const user = renderStudio(DRAFT);

    await user.click(button('套用「構圖輔助」'));
    const composition = within(card('構圖輔助'));
    expect(
      composition.getByText('關閉的項目缺少檔案，不會被抽中。')
    ).toBeVisible();

    await user.click(
      composition.getByRole('button', { name: /^old-canvas 0\.5/ })
    );
    expect(
      composition.getByText(/^開啟的項目缺少檔案，不能開始生圖/)
    ).toBeVisible();
  });
});

describe('the cards of a locked batch', () => {
  it.each([
    ['that stored its menus', 'alpine-lake'],
    ['that still writes prompts', 'misty-terraces'],
  ])('have no controls for a batch %s', (_, batchId) => {
    renderStudio(`/?batch=${batchId}&step=settings`);

    expect(cards()).toEqual(['基礎風格', '天氣隨機']);
    expect(within(section()).queryAllByRole('button')).toEqual([]);
    expect(
      within(card('基礎風格')).getByText('soft-light 0.5').closest('li')
    ).toHaveTextContent('關閉');
  });

  it('say that they show the stored menus', () => {
    renderStudio('/?batch=alpine-lake&step=settings');

    expect(within(section()).getByText(/開始生圖時存下的內容/)).toBeVisible();
  });
});
