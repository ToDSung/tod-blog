import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { createFakeClient } from '@/api/fake/client';
import { createDraftStore } from '@/state/draftStore';
import { createMenuStore } from '@/state/menuStore';
import { loadedSnapshot } from '@/test/clients';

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
  it.each([
    ['submit', 'images'],
    ['regenerate', 'mine'],
  ] as const)(
    'saves the prompts before it can %s',
    async (method, argument) => {
      const { batch, store } = createStore();
      const prompts = [{ id: 'mine', text: '自己寫的一則' }];

      store.change('coast-dawn', { prompts });
      store.change('coast-dawn', { settings: { steps: 9 } });
      const sent =
        method === 'submit'
          ? store.submit('coast-dawn', argument)
          : store.regenerate('coast-dawn', argument);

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
      store.submit('coast-dawn', 'images'),
      store.submit('coast-dawn', 'images'),
    ]);

    expect(results).toEqual([true, false]);
    expect(submitBatch).toHaveBeenCalledTimes(1);
  });

  it('forgets a deleted batch', async () => {
    const { client, store } = createStore();
    store.change('coast-dawn', { settings: { steps: 9 } });

    await client.deleteBatch('coast-dawn');

    expect(store.getDraft('coast-dawn').edits).toBeNull();
  });
});
