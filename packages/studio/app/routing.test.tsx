import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createFakeClient } from '@/test/fake/client';
import { button, currentStep, renderStudio } from '@/test/renderStudio';

const link = (name: string) => screen.getByRole('link', { name });
const url = () => window.location.pathname + window.location.search;

describe('the URL', () => {
  it('opens the batch and the step that it names', () => {
    renderStudio('/?batch=autumn-road&step=images');

    expect(currentStep()).toBe('生圖與結果');
    expect(url()).toBe('/?batch=autumn-road&step=images');
  });

  it.each([
    ['autumn-road', 'generate', '生圖與結果', 'images'],
    ['alpine-lake', 'result', '生圖與結果', 'images'],
    ['coast-dawn', 'result', '提示詞與設定', 'confirm'],
  ])(
    'opens the step that fits %s when it names the old step %s',
    (batchId, old, label, step) => {
      renderStudio(`/?batch=${batchId}&step=${old}`);

      expect(currentStep()).toBe(label);
      expect(url()).toBe(`/?batch=${batchId}&step=${step}`);
    }
  );

  it('is corrected when it names a disabled step', () => {
    renderStudio('/?batch=coast-dawn&step=images');

    expect(currentStep()).toBe('提示詞與設定');
    expect(url()).toBe('/?batch=coast-dawn&step=confirm');
  });

  it('keeps the batch when the user goes to the menus and back', async () => {
    const user = renderStudio('/?batch=coast-dawn');

    await user.click(link('LoRA 選單庫'));
    expect(url()).toBe('/loras?batch=coast-dawn&step=confirm');
    await user.click(link('回到「海岸晨光」'));

    expect(url()).toBe('/?batch=coast-dawn&step=confirm');
  });

  it.each(['回到「海岸晨光」', '批次'])(
    'returns through %s to the step that the user left',
    async name => {
      const user = renderStudio('/?batch=coast-dawn&step=settings');

      await user.click(link('LoRA 選單庫'));
      await user.click(screen.getByRole('button', { name: /^夜色/ }));
      await user.click(link(name));

      expect(currentStep()).toBe('基座');
    }
  );

  it('opens the menu that the user edits from a card', async () => {
    const user = renderStudio('/?batch=lake-valley');

    await user.click(link('編輯「天氣隨機」'));

    expect(url()).toBe(
      '/loras?batch=lake-valley&step=settings&menu=menu-weather'
    );
    expect(screen.getByRole('textbox', { name: '選單名稱' })).toHaveValue(
      '天氣隨機'
    );
  });

  it('decides which batch the menu switches change', async () => {
    const user = renderStudio('/loras?batch=lake-valley');
    const nightSwitch = () =>
      screen.getByRole('switch', { name: '套用「夜色」' });

    expect(nightSwitch()).not.toBeChecked();
    await user.click(nightSwitch());
    await user.click(link('回到「湖泊與山谷」'));

    expect(button('取消套用「夜色」')).toBeVisible();
  });

  it('opens the menus without any batch', async () => {
    const user = renderStudio('/loras', createFakeClient({ batches: [] }));

    expect(screen.queryByRole('switch', { name: /^套用/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^夜色/ }));

    expect(url()).toBe('/loras?menu=menu-night');
    expect(screen.getByRole('textbox', { name: '選單名稱' })).toHaveValue(
      '夜色'
    );
  });

  it('shows no menu switches for a batch that is running', () => {
    renderStudio('/loras?batch=alpine-lake');

    expect(screen.queryByRole('switch', { name: '套用「夜色」' })).toBeNull();
  });
});
