import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { button, elapse, renderStudio } from '@/test/renderStudio';

it('shows landscape pictures in their ratio', () => {
  renderStudio('/?batch=autumn-road');

  for (const picture of [
    button('第 1 張'),
    screen.getByRole('img', { name: '第 1 張圖片' }),
  ]) {
    expect(Number.parseFloat(picture.style.aspectRatio)).toBeCloseTo(
      1280 / 768
    );
  }
});

it('says that 「重畫」 is not finished', async () => {
  const user = renderStudio('/?batch=autumn-road');

  await user.click(button('重畫'));
  await elapse(100);

  expect(screen.getByText('這個功能還沒完成。')).toBeVisible();
});
