import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { Batch } from '@/api/types';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const clientWith = (
  prompts: number,
  status: Batch['status'] = { kind: 'review' }
) =>
  createFakeClient({
    batches: [
      seedBatch('mine', '我的批次', '2026-12-31T00:00:00Z', status, {
        prompts,
      }),
      seedBatch('other', '別的批次', '2026-12-31T00:00:00Z', { kind: 'draft' }),
    ],
  });

const batchOf = (client: StudioClient) =>
  loadedSnapshot(client).batches.find(({ id }) => id === 'mine')!;

const sentTexts = (client: StudioClient) =>
  batchOf(client).prompts.map(({ text }) => text);

const fields = () =>
  screen.queryAllByRole<HTMLTextAreaElement>('textbox', {
    name: /^第 \d+ 則提示詞$/,
  });

const shownTexts = () => fields().map(({ value }) => value);

const rewrite = async (user: User, index: number, text: string) => {
  await user.clear(fields()[index]);
  if (text) await user.type(fields()[index], text);
};

const answerDialog = async (user: User, name: string) => {
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', { name })
  );
  await elapse(0);
};

const confirmButton = () => button('確認並開始生圖');

const heading = () => screen.getByRole('heading', { name: '提示詞' });

describe('the list of prompts', () => {
  it('is sent as it is on screen, also right after the last change', async () => {
    const client = clientWith(4);
    const user = renderStudio('/', client);
    const [first, , , fourth] = shownTexts();

    await user.click(button('刪除第 2 則'));
    await answerDialog(user, '刪除');
    await user.click(button('新增一則'));
    await user.keyboard('沙洲上的晨霧');
    await rewrite(user, 1, '峽灣與瀑布');
    const shown = shownTexts();
    expect(shown).toEqual([first, '峽灣與瀑布', fourth, '沙洲上的晨霧']);
    await user.click(confirmButton());
    await elapse(0);

    expect(currentStep()).toBe('生圖與結果');
    expect(sentTexts(client)).toEqual(shown);
  });

  it('asks before it deletes, and keeps the prompt when the user goes back', async () => {
    const user = renderStudio('/', clientWith(3));
    const before = shownTexts();

    await user.click(button('刪除第 2 則'));
    await answerDialog(user, '返回');

    expect(shownTexts()).toEqual(before);
    expect(button('刪除第 2 則')).toHaveFocus();
  });

  it.each([
    [1, 1],
    [3, 2],
  ])(
    'gives the focus to a neighbour after deleting prompt %i of 3',
    async (place, neighbour) => {
      const user = renderStudio('/', clientWith(3));

      await user.click(button(`刪除第 ${place} 則`));
      await answerDialog(user, '刪除');

      expect(button(`刪除第 ${neighbour} 則`)).toHaveFocus();
    }
  );

  it('gives the focus to a new prompt', async () => {
    const user = renderStudio('/', clientWith(2));

    await user.click(button('新增一則'));

    expect(fields()).toHaveLength(3);
    expect(fields()[2]).toHaveFocus();
  });

  it('does not ask again after another window locked the batch meanwhile', async () => {
    const client = clientWith(3);
    const user = renderStudio('/', client);
    await user.click(button('刪除第 2 則'));

    await act(() =>
      client.regeneratePrompt('mine', batchOf(client).prompts[0].id)
    );
    await elapse(0);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await act(() => client.cancelBatch('mine'));
    await elapse(0);

    expect(fields()).toHaveLength(3);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('keeps its last prompt, and says why', async () => {
    const user = renderStudio('/', clientWith(1));
    const reason = '至少要保留一則，所以不能刪除。';

    expect(screen.getByText(reason)).toBeVisible();
    expect(button('刪除第 1 則')).toHaveAccessibleDescription(reason);
    await user.click(button('刪除第 1 則'));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(fields()).toHaveLength(1);
  });

  it('cannot be confirmed with a blank prompt, and says which one', async () => {
    const user = renderStudio('/', clientWith(3));
    const reason = '第 2 則是空白，填寫或刪除後才能開始生圖。';

    await rewrite(user, 1, '  ');
    expect(screen.getByText(reason)).toBeVisible();
    expect(confirmButton()).toBeDisabled();

    await rewrite(user, 1, '雨後的石灘');
    expect(screen.queryByText(reason)).toBeNull();
    expect(confirmButton()).toBeEnabled();
  });

  it('says why an empty list cannot be confirmed', () => {
    renderStudio('/', clientWith(0));

    expect(
      screen.getByText('清單是空的，新增一則提示詞後才能開始生圖。')
    ).toBeVisible();
  });

  it('keeps the total beside the button up to date', async () => {
    const user = renderStudio('/', clientWith(4));
    expect(screen.getByText('4 則 × 每則 3 張，共 12 張')).toBeVisible();

    await user.click(button('新增一則'));
    expect(screen.getByText('5 則 × 每則 3 張，共 15 張')).toBeVisible();

    await user.click(button('刪除第 1 則'));
    await answerDialog(user, '刪除');
    await user.click(button('刪除第 1 則'));
    await answerDialog(user, '刪除');
    expect(screen.getByText('3 則 × 每則 3 張，共 9 張')).toBeVisible();

    await user.click(button('回到基座'));
    await user.tripleClick(
      screen.getByRole('spinbutton', { name: '每則張數' })
    );
    await user.keyboard('5');
    await user.click(button('提示詞與設定'));
    expect(screen.getByText('3 則 × 每則 5 張，共 15 張')).toBeVisible();
  });

  it('starts nothing after a failed save, and says why', async () => {
    const client = clientWith(2);
    const user = renderStudio('/', {
      ...client,
      saveBatch: () => Promise.reject(new Error('磁碟已滿')),
    });

    await rewrite(user, 0, '峽灣與瀑布');
    await user.click(confirmButton());
    await elapse(0);

    expect(screen.getByText('沒有儲存：磁碟已滿')).toBeVisible();
    expect(batchOf(client).status.kind).toBe('review');
    expect(shownTexts()[0]).toBe('峽灣與瀑布');
  });

  it('accepts no change while it is being sent', async () => {
    const client = clientWith(2);
    const user = renderStudio('/', {
      ...client,
      saveBatch: () => new Promise(() => {}),
    });

    await rewrite(user, 0, '峽灣與瀑布');
    await user.click(confirmButton());

    fields().forEach(field => expect(field).toBeDisabled());
    expect(button('新增一則')).toBeDisabled();
    expect(button('刪除第 1 則')).toBeDisabled();
    // A browser takes the focus from a disabled button, which jsdom does not.
    expect(confirmButton()).toHaveAttribute('aria-disabled', 'true');
    expect(confirmButton()).toBeEnabled();
  });

  it('can only be read in a batch that is running', () => {
    renderStudio('/?batch=alpine-lake&step=confirm');

    expect(fields()).toHaveLength(0);
    expect(
      within(screen.getByRole('list', { name: '提示詞清單' })).getAllByRole(
        'listitem'
      )
    ).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /則$/ })).toBeNull();
  });
});

describe('regenerating one prompt', () => {
  it('replaces only that one, and then marks and focuses it', async () => {
    const user = renderStudio('/', clientWith(4));
    await rewrite(user, 0, '峽灣與瀑布');
    const before = shownTexts();

    await user.click(button('重新產生第 3 則'));
    await elapse(0);
    expect(screen.getByText('峽灣與瀑布')).toBeVisible();
    expect(fields()).toHaveLength(0);
    expect(heading()).toHaveFocus();
    await elapse(5000);

    const after = shownTexts();
    expect(after[2]).not.toBe(before[2]);
    expect(after.toSpliced(2, 1)).toEqual(before.toSpliced(2, 1));
    expect(screen.getAllByText('已重新產生')).toHaveLength(1);
    expect(fields()[2]).toHaveAccessibleDescription('已重新產生');
    expect(fields()[2]).toHaveFocus();
    expect(screen.getByText('第 3 則已重新產生。')).toBeInTheDocument();
  });

  it('leaves the focus where the user went meanwhile', async () => {
    const user = renderStudio('/', clientWith(4));

    await user.click(button('重新產生第 3 則'));
    await user.click(button('提示詞與設定'));
    await elapse(5000);

    expect(screen.getByText('已重新產生')).toBeVisible();
    expect(button('提示詞與設定')).toHaveFocus();
  });

  it('marks nothing after it was cancelled', async () => {
    const user = renderStudio('/', clientWith(4));
    const before = shownTexts();

    await user.click(button('重新產生第 3 則'));
    await user.click(button('取消批次'));
    await elapse(0);

    expect(shownTexts()).toEqual(before);
    expect(screen.queryByText('已重新產生')).toBeNull();
    expect(heading()).toHaveFocus();
  });

  it('changes nothing when it is interrupted, and marks the prompt once resumed', async () => {
    const user = renderStudio('/', clientWith(4));
    const before = shownTexts();
    await user.click(button('重新產生第 3 則'));
    // Long enough for the engine to change and to start on the prompt.
    await elapse(2100);
    expect(screen.getByText(/^重新產生第 3 則/)).toBeVisible();

    await user.click(button('停止'));
    await elapse(1000);
    expect(screen.getByText(/^引擎已停止。重新產生第 3 則/)).toBeVisible();
    for (const text of before) expect(screen.getByText(text)).toBeVisible();

    await user.click(button('繼續批次'));
    await elapse(5000);
    const after = shownTexts();
    expect(after[2]).not.toBe(before[2]);
    expect(after.toSpliced(2, 1)).toEqual(before.toSpliced(2, 1));
    expect(screen.getAllByText('已重新產生')).toHaveLength(1);
    expect(fields()[2]).toHaveAccessibleDescription('已重新產生');
  });

  it('shows the page when the prompt is not in the list', () => {
    renderStudio(
      '/',
      clientWith(2, { kind: 'prompting', regeneratingId: 'unknown' })
    );

    expect(heading()).toBeVisible();
  });

  it('names the batch that it waits for', async () => {
    const user = renderStudio('/?batch=other', clientWith(4));
    await user.click(button('產生提示詞'));
    await user.click(screen.getByRole('button', { name: /^我的批次/ }));

    await user.click(button('重新產生第 3 則'));

    expect(
      screen.getByText('排在「別的批次」後面，輪到時重新產生第 3 則。')
    ).toBeVisible();
  });
});

it('has the focus after the settings sent the batch', async () => {
  const user = renderStudio('/?batch=other', clientWith(0));

  await user.click(button('產生提示詞'));
  await elapse(0);

  expect(heading()).toHaveFocus();
});

it.each([
  [0, '取消後回到「編輯中」，設定會保留。', '基座'],
  [2, '取消後回到「待確認」，2 則提示詞會保留。', '提示詞與設定'],
])(
  'says where a cancelled batch with %i prompts goes',
  async (prompts, text, step) => {
    const user = renderStudio(
      '/',
      clientWith(prompts, {
        kind: 'interrupted',
        work: 'prompts',
        regeneratingId: null,
        reason: '引擎已停止',
      })
    );
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.getByText(/^引擎已停止。/)).toBeVisible();
    expect(button('繼續批次')).toBeEnabled();

    await user.click(button('取消批次'));

    expect(currentStep()).toBe(step);
  }
);

it('says that a lack of resources paused it', () => {
  renderStudio(
    '/',
    clientWith(1, {
      kind: 'paused',
      work: 'prompts',
      regeneratingId: null,
      since: '2026-12-31T00:00:00Z',
    })
  );

  expect(
    screen.getByText('資源不足，已暫停。已產生 1 則，共 4 則。')
  ).toBeVisible();
});
