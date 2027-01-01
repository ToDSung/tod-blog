import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { renderStudio } from '@/test/renderStudio';

it('shows finished and unfinished landscape pictures in their ratio', () => {
  renderStudio('/?batch=alpine-lake');

  for (const picture of [
    screen.getByRole('img', { name: '第 1 張' }),
    screen.getByText('生圖中'),
  ]) {
    expect(Number.parseFloat(picture.style.aspectRatio)).toBeCloseTo(
      1280 / 768
    );
  }
});
