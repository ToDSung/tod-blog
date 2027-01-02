import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { Thumbnail } from '@/components/ThumbnailGrid';

import ThumbnailGrid from '@/components/ThumbnailGrid';

const places = (aspectRatio: number): Thumbnail[] => [
  { aspectRatio, kind: 'image', id: '1', label: '第 1 張', src: '/1' },
  { aspectRatio, kind: 'incomplete', id: '2', label: '第 2 張，未完成' },
  { aspectRatio, kind: 'current', id: '3', label: '生圖中' },
  { aspectRatio, kind: 'pending', id: '4', label: '4' },
];

const renderGrid = (thumbnails: Thumbnail[]) =>
  render(
    <ThumbnailGrid
      label='圖片'
      thumbnails={thumbnails}
      onOpen={() => {}}
      onShowDetails={() => {}}
    />
  );

it('gives every kind of place the ratio of the pictures', () => {
  renderGrid(places(2));

  for (const place of [
    screen.getByLabelText('第 1 張'),
    screen.getByLabelText('第 2 張，未完成'),
    screen.getByText('生圖中'),
    screen.getByText('4'),
  ]) {
    expect(place).toHaveStyle({ aspectRatio: '2' });
  }
});

it.each([0.5, 0.8, 1, 5 / 3, 2])(
  'gives thumbnails of the ratio %s the same area',
  aspectRatio => {
    renderGrid(places(aspectRatio));

    const columns = screen.getByRole('list').style.gridTemplateColumns;
    const width = Number(/([\d.]+)rem/.exec(columns)?.[1]);
    expect(width ** 2 / aspectRatio).toBeCloseTo(9 ** 2 / 0.8, 0);
  }
);
