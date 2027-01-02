import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useMenus } from '@/state/useMenus';
import { createFakeClient } from '@/test/fake/client';
import { button, elapse, renderStudio } from '@/test/renderStudio';

/** Edits a menu on every screen, also where a locked batch has no controls. */
const Probe = () => {
  const { change } = useMenus();
  const item = { id: 'mine', enabled: true, lora: 'river-stone', weight: 0.9 };
  return (
    <button
      type='button'
      onClick={() => change('menu-base', { items: [item] })}
    >
      修改選單
    </button>
  );
};

/** A client whose saves fail until the test repairs it. */
const createBrokenClient = () => {
  const client = createFakeClient();
  let broken = true;
  const guard = () => {
    if (broken) throw new Error('磁碟已滿');
  };
  return {
    client: {
      ...client,
      saveBatch: async (...args: Parameters<typeof client.saveBatch>) => {
        guard();
        await client.saveBatch(...args);
      },
      saveMenu: async (...args: Parameters<typeof client.saveMenu>) => {
        guard();
        await client.saveMenu(...args);
      },
    },
    repair: () => {
      broken = false;
    },
  };
};

const FAILED = '選單「基礎風格」沒有儲存，磁碟已滿';

describe('menu edits', () => {
  it('show in the card and in the library before they are saved', async () => {
    const user = renderStudio(
      '/?batch=lake-valley',
      createBrokenClient().client,
      <Probe />
    );

    await user.click(button('修改選單'));
    const card = screen.getByRole('article', { name: '基礎風格' });
    expect(within(card).getByText('river-stone 0.9')).toBeVisible();

    await user.click(screen.getByRole('link', { name: '編輯「基礎風格」' }));
    expect(
      screen.getByRole('spinbutton', { name: 'river-stone 的權重' })
    ).toHaveValue(0.9);
    expect(
      screen.getByRole('button', { name: /^基礎風格\s*開啟 1 項/ })
    ).toBeVisible();
  });

  it('do not change the menus of a locked batch', async () => {
    const user = renderStudio(
      '/?batch=alpine-lake&step=settings',
      createFakeClient(),
      <Probe />
    );

    await user.click(button('修改選單'));

    expect(screen.queryByText('river-stone 0.9')).toBeNull();
  });

  it('share the save status and the retry with the batch', async () => {
    const { client, repair } = createBrokenClient();
    const user = renderStudio('/?batch=lake-valley', client, <Probe />);

    await user.click(button('修改選單'));
    expect(screen.getByText('儲存中')).toBeVisible();
    await elapse(1000);
    expect(screen.getByText(FAILED)).toBeVisible();
    await user.click(screen.getByRole('switch', { name: '動態提示詞' }));
    await elapse(1000);
    expect(screen.getByText('沒有儲存：磁碟已滿')).toBeVisible();

    repair();
    await user.click(button('再試一次'));
    await elapse(0);
    expect(screen.getByText('已儲存')).toBeVisible();
  });

  it('explain on the batch why it was not submitted', async () => {
    const { client, repair } = createBrokenClient();
    const user = renderStudio('/?batch=coast-dawn', client, <Probe />);

    await user.click(button('修改選單'));
    await user.click(button('確認並開始生圖'));
    await elapse(0);
    expect(screen.getByText(`沒有送出：${FAILED}`)).toBeVisible();

    repair();
    await user.click(button('再試一次'));
    await elapse(0);
    expect(screen.getByText('已儲存')).toBeVisible();
  });

  it('have a save status without any batch', async () => {
    const { client } = createBrokenClient();
    const user = renderStudio(
      '/loras',
      { ...client, ...withoutBatches() },
      <Probe />
    );
    expect(screen.getByText('已儲存')).toBeVisible();

    await user.click(button('修改選單'));
    await elapse(1000);

    expect(screen.getByText(FAILED)).toBeVisible();
  });
});

const withoutBatches = () => {
  const { getSnapshot, subscribe } = createFakeClient({ batches: [] });
  return { getSnapshot, subscribe };
};
