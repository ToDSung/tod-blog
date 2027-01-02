import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { imageSettingsOf } from '@/lib/imageSettings';
import { createDraftStore } from '@/state/draftStore';
import { createMenuStore } from '@/state/menuStore';
import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';

const IMAGES = { work: 'images', promptIds: null } as const;

const createStore = (changes: Partial<StudioClient> = {}) => {
  const client = { ...createFakeClient(), ...changes };
  const batch = () =>
    loadedSnapshot(client).batches.find(({ id }) => id === 'coast-dawn')!;
  return {
    batch,
    client,
    store: createDraftStore(client, createMenuStore(client)),
  };
};

describe('draftStore', () => {
  it.each(['submit', 'regenerate'] as const)(
    'saves the prompts before it can %s',
    async method => {
      const { batch, store } = createStore();
      const prompts = [{ id: 'mine', settings: null, text: '自己寫的一則' }];

      store.change('coast-dawn', { prompts });
      store.change('coast-dawn', { settings: { steps: 9 } });
      const sent =
        method === 'submit'
          ? store.submit('coast-dawn', IMAGES)
          : store.regenerate('coast-dawn', 'mine');

      expect(await sent).toBe(true);
      expect(batch().status.kind).not.toBe('review');
      expect(batch().prompts).toEqual(prompts);
      expect(batch().settings.steps).toBe(9);
      expect(store.getDraft('coast-dawn').edits).toBeNull();
    }
  );

  it('does not regenerate after a failed save', async () => {
    const { batch, store } = createStore({
      saveBatch: () => Promise.reject(new Error('磁碟已滿')),
    });

    store.change('coast-dawn', { prompts: [] });

    expect(await store.regenerate('coast-dawn', 'prompt-1')).toBe(false);
    expect(batch().status.kind).toBe('review');
    expect(store.getDraft('coast-dawn').edits?.prompts).toEqual([]);
  });

  it('sends one of two submits in a row', async () => {
    const submitBatch = vi.fn(() => Promise.resolve());
    const { store } = createStore({ submitBatch });

    const results = await Promise.all([
      store.submit('coast-dawn', IMAGES),
      store.submit('coast-dawn', IMAGES),
    ]);

    expect(results).toEqual([true, false]);
    expect(submitBatch).toHaveBeenCalledTimes(1);
  });

  describe('with a final size above the limit', () => {
    const OVERSIZE = { height: 1280, width: 1040 };
    const REASON =
      '最後的尺寸是 2080 × 2560，超過上限（寬乘高 5,242,880 像素，相當於 2048 × 2560）。請降低放大倍率、寬或高。';

    it.each([{ work: 'prompts' } as const, IMAGES])(
      'neither saves nor sends the $work, until the settings change',
      async submission => {
        const saveBatch = vi.fn(() => Promise.resolve());
        const submitBatch = vi.fn(() => Promise.resolve());
        const { store } = createStore({ saveBatch, submitBatch });
        store.change('coast-dawn', { settings: OVERSIZE });

        expect(await store.submit('coast-dawn', submission)).toBe(false);
        expect(store.getSubmission('coast-dawn').error).toBe(REASON);
        expect(saveBatch).not.toHaveBeenCalled();
        expect(submitBatch).not.toHaveBeenCalled();

        store.change('coast-dawn', { settings: { width: 1024 } });
        expect(store.getSubmission('coast-dawn').error).toBeNull();
        expect(await store.submit('coast-dawn', submission)).toBe(true);
      }
    );

    it('of one prompt is refused with its place, unless it is not drawn', async () => {
      const { batch, store } = createStore();
      const [first, second, ...rest] = batch().prompts;
      const own = { ...imageSettingsOf(batch().settings), ...OVERSIZE };
      store.change('coast-dawn', {
        prompts: [first, { ...second, settings: own }, ...rest],
      });

      expect(await store.submit('coast-dawn', IMAGES)).toBe(false);
      expect(store.getSubmission('coast-dawn').error).toBe(
        `第 2 則：${REASON}`
      );
      expect(
        await store.submit('coast-dawn', {
          work: 'images',
          promptIds: [first.id],
        })
      ).toBe(true);
    });

    it('still regenerates a prompt', async () => {
      const { store } = createStore();
      store.change('coast-dawn', { settings: OVERSIZE });

      expect(await store.regenerate('coast-dawn', 'prompt-1')).toBe(true);
    });

    it('reports an invalid text first', async () => {
      const { store } = createStore();
      store.change('coast-dawn', { settings: OVERSIZE });
      store.addProblem({
        element: document.createElement('input'),
        reason: '寬不對。',
      });

      await store.submit('coast-dawn', IMAGES);

      expect(store.getSubmission('coast-dawn').error).toBe('寬不對。');
    });
  });

  it('forgets a deleted batch', async () => {
    const { client, store } = createStore();
    store.change('coast-dawn', { settings: { steps: 9 } });

    await client.deleteBatch('coast-dawn');

    expect(store.getDraft('coast-dawn').edits).toBeNull();
  });
});
