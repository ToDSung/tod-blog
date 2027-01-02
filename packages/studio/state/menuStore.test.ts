import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { createDraftStore } from '@/state/draftStore';
import { createMenuStore } from '@/state/menuStore';
import { createConnectionClient, loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';

const BATCH = 'coast-dawn';
const DRAW = {
  count: 3,
  maxMultiplier: 1,
  minMultiplier: 1,
  scope: 'own',
} as const;

/** Logs the writes. The named operations fail or wait. */
const createStores = (changes: Partial<StudioClient> = {}) => {
  const fake = createFakeClient();
  const calls: string[] = [];
  const target = { ...fake, ...changes };
  const client: StudioClient = {
    ...target,
    renameMenu: (menuId, name) => {
      calls.push(`rename ${menuId}`);
      return target.renameMenu(menuId, name);
    },
    reorderMenus: menuIds => {
      calls.push('reorder');
      return target.reorderMenus(menuIds);
    },
    saveBatch: (batchId, content) => {
      calls.push('save batch');
      return target.saveBatch(batchId, content);
    },
    saveMenu: (menuId, content) => {
      calls.push(`save ${menuId}`);
      return target.saveMenu(menuId, content);
    },
    submitBatch: (batchId, submission) => {
      calls.push(`submit ${submission.work}`);
      return target.submitBatch(batchId, submission);
    },
  };
  const menuStore = createMenuStore(client);
  const draftStore = createDraftStore(client, menuStore);
  const menuIds = loadedSnapshot(client).menus.map(({ id }) => id);
  return { calls, client, draftStore, menuIds, menuStore };
};

const IMAGES = { work: 'images', promptIds: null } as const;

const fail = () => Promise.reject(new Error('磁碟已滿'));

const deferred = () => {
  let finish = () => {};
  const promise = new Promise<void>(resolve => {
    finish = resolve;
  });
  return { finish, promise };
};

describe('menuStore', () => {
  it('saves the edits of a menu after a pause, in one request', async () => {
    const { calls, client, menuStore } = createStores();

    menuStore.change('menu-base', { draw: DRAW });
    menuStore.change('menu-base', { items: [] });
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);

    expect(calls).toEqual(['save menu-base']);
    expect(loadedSnapshot(client).menus[0]).toMatchObject({
      draw: DRAW,
      items: [],
    });
    expect(menuStore.getState().drafts.size).toBe(0);
  });

  it('drops the edits of a menu that disappears', async () => {
    const { calls, client, menuStore } = createStores();

    menuStore.change('menu-base', { draw: DRAW });
    await client.deleteMenu('menu-base');
    expect(menuStore.getState().drafts.size).toBe(0);

    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
  });

  it('saves the edits when the connection is back', async () => {
    const { client, setConnection } = createConnectionClient('connected');
    const saveMenu = vi.fn(fail);
    const menuStore = createMenuStore({ ...client, saveMenu });
    await setConnection('lost');
    menuStore.change('menu-base', { draw: DRAW });
    await vi.advanceTimersByTimeAsync(1000);

    await setConnection('connected');

    expect(saveMenu).toHaveBeenCalledTimes(2);
  });

  it('saves again when a save from before the connection fails late', async () => {
    const { client, setConnection } = createConnectionClient('lost');
    let reject: (error: Error) => void = () => {};
    const saveMenu = vi
      .fn(client.saveMenu)
      .mockImplementationOnce(() => new Promise((_, fail) => (reject = fail)));
    const menuStore = createMenuStore({ ...client, saveMenu });
    menuStore.change('menu-base', { draw: DRAW });
    await vi.advanceTimersByTimeAsync(1000);

    await setConnection('connected');
    expect(saveMenu).toHaveBeenCalledTimes(1);
    reject(new Error('無法連線'));
    await vi.advanceTimersByTimeAsync(0);

    expect(saveMenu).toHaveBeenCalledTimes(2);
    expect(menuStore.getState().drafts.size).toBe(0);
  });

  it('duplicates a menu with its latest edits', async () => {
    const { client, menuStore } = createStores();

    menuStore.change('menu-base', { draw: DRAW });
    const copyId = await menuStore.duplicate('menu-base');

    const copy = loadedSnapshot(client).menus.find(({ id }) => id === copyId);
    expect(copy?.draw).toEqual(DRAW);
  });

  it('duplicates a menu after its running rename', async () => {
    const { finish, promise } = deferred();
    const fake = createFakeClient();
    const menuStore = createMenuStore({
      ...fake,
      renameMenu: async (menuId, name) => {
        await promise;
        await fake.renameMenu(menuId, name);
      },
    });

    const rename = menuStore.rename('menu-base', '水彩');
    const copying = menuStore.duplicate('menu-base');
    await vi.advanceTimersByTimeAsync(100);
    finish();
    await rename;
    const copyId = await copying;

    const copy = loadedSnapshot(fake).menus.find(({ id }) => id === copyId);
    expect(copy?.name).toBe('水彩 複本');
  });
});

describe('submitting images', () => {
  it('saves the applied menus, then the batch, then submits', async () => {
    const { calls, client, draftStore, menuStore } = createStores();

    draftStore.change(BATCH, { settings: { steps: 9 } });
    menuStore.change('menu-base', { draw: DRAW });
    expect(await draftStore.submit(BATCH, IMAGES)).toBe(true);

    expect(calls).toEqual(['save menu-base', 'save batch', 'submit images']);
    const batch = loadedSnapshot(client).batches.find(({ id }) => id === BATCH);
    expect(batch?.appliedMenus?.[0].draw).toEqual(DRAW);
  });

  it('is blocked by a failed save, and names the menu', async () => {
    const { calls, draftStore, menuStore } = createStores({ saveMenu: fail });

    menuStore.change('menu-base', { draw: DRAW });
    expect(await draftStore.submit(BATCH, IMAGES)).toBe(false);

    expect(calls).toEqual(['save menu-base']);
    expect(draftStore.getSubmission(BATCH).error).toBe(
      '選單「基礎風格」沒有儲存，磁碟已滿'
    );
    expect(menuStore.getState().drafts.size).toBe(1);
  });

  it('follows the menus that the unsaved edits apply', async () => {
    const { draftStore, menuStore } = createStores({ saveMenu: fail });

    menuStore.change('menu-night', { draw: DRAW });
    draftStore.change(BATCH, { settings: { menuIds: ['menu-night'] } });

    expect(await draftStore.submit(BATCH, IMAGES)).toBe(false);
  });

  it.each([
    [true, ['save menu-base', 'save menu-night', 'save batch']],
    [false, ['save menu-base', 'save batch']],
  ])(
    'saves the menus of the second stage only when it is on: %s',
    async (enabled, saves) => {
      const { calls, client, draftStore, menuStore } = createStores();
      const batch = loadedSnapshot(client).batches.find(
        ({ id }) => id === BATCH
      )!;
      const secondStage = {
        ...batch.settings.secondStage,
        enabled,
        menuIds: ['menu-base', 'menu-night'],
      };

      draftStore.change(BATCH, { settings: { secondStage } });
      menuStore.change('menu-base', { draw: DRAW });
      menuStore.change('menu-night', { draw: DRAW });
      expect(await draftStore.submit(BATCH, IMAGES)).toBe(true);

      expect(calls).toEqual([...saves, 'submit images']);
    }
  );

  it('is not blocked by a menu that the batch does not apply', async () => {
    const { draftStore, menuStore } = createStores({
      renameMenu: fail,
      saveMenu: fail,
    });

    menuStore.change('menu-night', { draw: DRAW });
    const rename = menuStore.rename('menu-night', '深夜').catch(() => 'failed');

    expect(await draftStore.submit(BATCH, IMAGES)).toBe(true);
    expect(await rename).toBe('failed');
  });

  it('waits for a running reorder', async () => {
    const { finish, promise } = deferred();
    const { calls, draftStore, menuIds, menuStore } = createStores({
      reorderMenus: () => promise,
    });

    const reorder = menuStore.reorder(menuIds.toReversed());
    menuStore.change('menu-base', { draw: DRAW });
    const submit = draftStore.submit(BATCH, IMAGES);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(['reorder']);

    finish();
    await reorder;
    expect(await submit).toBe(true);
    expect(calls).toEqual(['reorder', 'save menu-base', 'submit images']);
  });

  it.each([
    ['reorder', { reorderMenus: fail }, '選單的順序沒有儲存，磁碟已滿'],
    ['rename', { renameMenu: fail }, '選單「基礎風格」沒有儲存，磁碟已滿'],
  ] as const)(
    'is blocked by a failed %s',
    async (operation, changes, reason) => {
      const { calls, draftStore, menuIds, menuStore } = createStores(changes);

      const running =
        operation === 'reorder'
          ? menuStore.reorder(menuIds)
          : menuStore.rename('menu-base', '底色');
      const settled = running.catch(() => {});
      expect(await draftStore.submit(BATCH, IMAGES)).toBe(false);
      await settled;

      expect(draftStore.getSubmission(BATCH).error).toBe(reason);
      expect(calls).not.toContain('submit images');
    }
  );

  it.each(['submit', 'regenerate'] as const)(
    'is the only one that waits: %s of prompts does not',
    async method => {
      const { calls, draftStore, menuStore } = createStores({ saveMenu: fail });

      menuStore.change('menu-base', { draw: DRAW });
      const sent =
        method === 'submit'
          ? draftStore.submit(BATCH, { work: 'prompts' })
          : draftStore.regenerate(BATCH, 'prompt-1');

      expect(await sent).toBe(true);
      expect(calls).not.toContain('save menu-base');
    }
  );
});
