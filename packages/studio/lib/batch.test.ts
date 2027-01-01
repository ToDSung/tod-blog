import { describe, expect, it } from 'vitest';

import type { BatchStatus } from '@/api/types';

import { batchAhead, plannedImages, progressPercent } from '@/lib/batch';
import { seedBatch } from '@/test/fake/seed';

const createdAt = '2026-12-31T00:00:00Z';
const batch = (
  id: string,
  status: BatchStatus = { kind: 'queued', work: 'images' },
  options?: Parameters<typeof seedBatch>[4]
) => seedBatch(id, id, createdAt, status, options);

describe('batchAhead', () => {
  const data = {
    batches: [batch('a'), batch('b'), batch('c'), batch('other')],
    queue: ['a', 'b', 'c'],
  };

  it.each([
    ['the first batch', 'a', undefined],
    ['the middle batch', 'b', 'a'],
    ['the last batch', 'c', 'b'],
    ['a batch outside the queue', 'other', 'c'],
  ])('for %s', (_, id, expected) => {
    expect(batchAhead(data, id)?.id).toBe(expected);
  });
});

describe('plannedImages', () => {
  it.each<[string, BatchStatus, number, number]>([
    ['the requested prompts of a draft', { kind: 'draft' }, 0, 12],
    ['the prompts in review', { kind: 'review' }, 2, 6],
    ['nothing when the review has no prompts', { kind: 'review' }, 0, 0],
  ])('counts %s', (_, status, prompts, expected) => {
    expect(plannedImages(batch('a', status, { prompts }))).toBe(expected);
  });
});

describe('progressPercent', () => {
  it('leaves out incomplete images', () => {
    const { images, ...rest } = batch(
      'a',
      { kind: 'generating', samplingStep: 0, stage: 'first' },
      { prompts: 4, images: 4 }
    );
    images[3] = { ...images[3], state: 'incomplete' };

    expect(progressPercent({ ...rest, images })).toBe(25);
  });

  it('reads as one prompt while one is regenerated', () => {
    const status = { kind: 'prompting', regeneratingId: 'prompt-1' } as const;

    expect(progressPercent(batch('a', status, { prompts: 4 }))).toBe(0);
  });
});
