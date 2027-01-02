import { describe, expect, it } from 'vitest';

import type { BatchStatus } from '@/api/types';

import { batchAhead, progressPercent } from '@/lib/batch';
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

  it('counts the current round, with the steps of the prompt it draws', () => {
    const drawn = batch(
      'a',
      { kind: 'generating', samplingStep: 5, stage: 'first' },
      { prompts: 2, images: 6 }
    );
    const own = { ...drawn.settings, imagesPerPrompt: 1, steps: 10 };
    const [first, second] = drawn.prompts;

    expect(
      progressPercent({
        ...drawn,
        prompts: [first, { ...second, settings: own }],
        round: { number: 2, groups: [{ promptId: second.id, imageCount: 1 }] },
      })
    ).toBe(50);
  });

  it('reads as one prompt while one is regenerated', () => {
    const status = { kind: 'prompting', regeneratingId: 'prompt-1' } as const;

    expect(progressPercent(batch('a', status, { prompts: 4 }))).toBe(0);
  });
});
