import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import type { Thumbnail } from '@/components/ThumbnailGrid';

import ThumbnailGrid from '@/components/ThumbnailGrid';

const THUMBNAILS: Thumbnail[] = [
  { kind: 'image', id: '1', background: 'none', label: '第 1 張' },
  { kind: 'incomplete', id: '2', label: '第 2 張，未完成' },
  { kind: 'current', id: '3', label: '生圖中' },
  { kind: 'pending', id: '4', label: '4' },
];

const places = () => [
  screen.getByLabelText('第 1 張'),
  screen.getByLabelText('第 2 張，未完成'),
  screen.getByText('生圖中'),
  screen.getByText('4'),
];

it.each([undefined, () => {}])(
  'gives every kind of place the ratio of the pictures',
  onSelect => {
    render(
      <ThumbnailGrid
        aspectRatio={2}
        label='圖片'
        thumbnails={THUMBNAILS}
        onSelect={onSelect}
      />
    );

    places().forEach(place => expect(place).toHaveStyle({ aspectRatio: '2' }));
  }
);

it.each([0.5, 0.8, 1, 5 / 3, 2])(
  'gives thumbnails of the ratio %s the same area',
  aspectRatio => {
    render(
      <ThumbnailGrid aspectRatio={aspectRatio} label='圖片' thumbnails={[]} />
    );

    const columns = screen.getByRole('list').style.gridTemplateColumns;
    const width = Number(/([\d.]+)rem/.exec(columns)?.[1]);
    expect(width ** 2 / aspectRatio).toBeCloseTo(9 ** 2 / 0.8, 0);
  }
);
