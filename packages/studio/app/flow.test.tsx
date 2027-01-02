import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, currentStep, elapse, renderStudio } from '@/test/renderStudio';

describe('batch flow', () => {
  it('takes a new batch from the settings to the result within 25 seconds', async () => {
    const user = renderStudio();

    await user.click(button('新批次'));
    expect(currentStep()).toBe('基座');
    await user.click(button('產生提示詞'));
    expect(currentStep()).toBe('提示詞與設定');
    await elapse(5000);
    await user.click(button('確認並開始生圖'));
    await elapse(0);
    expect(currentStep()).toBe('生圖與結果');
    await elapse(17_000);

    expect(currentStep()).toBe('生圖與結果');
    expect(screen.getByText('共 12 張圖片。')).toBeVisible();
  }, 20_000);

  it('skips the prompts step when the prompt is used as it is', async () => {
    const user = renderStudio('/?batch=lake-valley');

    await user.click(screen.getByRole('radio', { name: '直接使用' }));
    expect(screen.getByText(/1 則 × 每則 3 張，共 3 張/)).toBeVisible();
    await user.click(button('開始生圖'));
    await elapse(0);

    expect(currentStep()).toBe('生圖與結果');
    expect(button('提示詞與設定')).toBeDisabled();
  });

  it('names the batch that a new one will wait for', async () => {
    const user = renderStudio('/?batch=lake-valley');
    await user.click(button('產生提示詞'));

    await user.click(screen.getByRole('button', { name: /^海岸晨光/ }));

    expect(screen.getByText(/會排在「湖泊與山谷」後面/)).toBeVisible();
  });

  it.each([
    ['alpine-lake', '生圖與結果', '取消'],
    ['moor-night', '提示詞與設定', '待確認'],
    ['bamboo-path', '基座', '編輯中'],
  ])('cancels %s and shows %s', async (batchId, step, status) => {
    const user = renderStudio(`/?batch=${batchId}`);

    await user.click(button('取消批次'));

    expect(currentStep()).toBe(step);
    const list = screen.getByRole('complementary', { name: '批次清單' });
    const selected = within(list)
      .getAllByRole('button')
      .find(element => element.getAttribute('aria-current') === 'true');
    expect(within(selected!).getByText(status)).toBeVisible();
  });

  it('resumes an interrupted batch', async () => {
    const user = renderStudio('/?batch=cliff-rain');

    await user.click(button('繼續批次'));

    expect(
      screen.getByText('已完成 4 張，共 12 張。正在畫第 5 張。')
    ).toBeVisible();
  });

  it('regenerates one prompt and returns to the review', async () => {
    const client = createFakeClient();
    renderStudio('/?batch=coast-dawn', client);
    const texts = () =>
      screen.getAllByRole('listitem').flatMap(item => {
        const field = within(item).queryByRole('textbox');
        return field ? [(field as HTMLTextAreaElement).value] : [];
      });
    const before = texts();

    await act(() => client.regeneratePrompt('coast-dawn', 'prompt-2'));
    expect(screen.getByText('等待引擎，輪到時重新產生第 2 則。')).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: '產生提示詞的進度' })
    ).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText(/^0 \/ 1 則/)).toBeVisible();
    await elapse(5000);

    const after = texts();
    expect(after).toHaveLength(4);
    expect(after[1]).not.toBe(before[1]);
    expect(after.toSpliced(1, 1)).toEqual(before.toSpliced(1, 1));
  });

  it('counts no image and accepts no submit without prompts', async () => {
    const client = createFakeClient({
      batches: [
        seedBatch('empty', '空的清單', '2026-12-31T00:00:00Z', {
          kind: 'review',
        }),
      ],
    });
    renderStudio('/?batch=empty', client);

    expect(screen.getByText(/0 則 × 每則 3 張，共 0 張/)).toBeVisible();
    expect(button('確認並開始生圖')).toBeDisabled();
  });

  it('interrupts the queued batches too when the engine is stopped', async () => {
    const user = renderStudio('/?batch=lake-valley');
    await user.click(button('產生提示詞'));
    await user.click(screen.getByRole('button', { name: /^海岸晨光/ }));
    await user.click(button('確認並開始生圖'));

    await elapse(2500);
    await user.click(button('停止'));
    await elapse(5000);

    expect(button('繼續批次')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('引擎已停止');
    expect(
      screen.getByRole('button', { name: /^湖泊與山谷\s*中斷/ })
    ).toBeVisible();
  });
});

describe('the focus after a step change', () => {
  it('goes to the current step when the user returns to the settings', async () => {
    const user = renderStudio('/?batch=coast-dawn');

    await user.click(button('回到基座'));

    expect(currentStep()).toBe('基座');
    expect(button('基座')).toHaveFocus();
  });

  it('goes to the heading when the cancel button goes away', async () => {
    const user = renderStudio('/?batch=alpine-lake');

    await user.click(button('取消批次'));
    await elapse(0);

    expect(screen.getByRole('heading', { name: '高山湖泊' })).toHaveFocus();
  });

  it('goes to the heading after the prompts were discarded', async () => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');

    await user.click(button('重新產生整批'));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: '重新產生整批',
      })
    );
    await elapse(500);

    expect(screen.getByRole('heading', { name: '提示詞' })).toHaveFocus();
  });

  it('is left alone when the page opens', () => {
    renderStudio('/?batch=lake-valley');

    expect(document.body).toHaveFocus();
  });

  it('stays on the batch that the user opened', async () => {
    const user = renderStudio('/?batch=coast-dawn');

    await user.click(screen.getByRole('button', { name: /^湖泊與山谷/ }));

    expect(currentStep()).toBe('基座');
    expect(screen.getByRole('button', { name: /^湖泊與山谷/ })).toHaveFocus();
  });
});
