import type { StudioClient } from '@/api/client';
import type { LoraMenu, LoraMenuContent } from '@/api/types';
import type { Draft } from '@/state/autosave';

import { createAutosave } from '@/state/autosave';
import { isMenuEdits } from '@/state/storedEdits';

export type MenuEdits = Partial<LoraMenuContent>;

export interface MenuState {
  drafts: ReadonlyMap<string, Draft<MenuEdits>>;
  renaming: boolean;
  reordering: boolean;
}

export const applyMenuEdits = (
  menu: LoraMenu,
  edits: MenuEdits | null,
  loras: string[]
): LoraMenu => ({
  ...menu,
  draw: edits?.draw ?? menu.draw,
  items:
    edits?.items?.map(item => ({
      ...item,
      fileMissing: !loras.includes(item.lora),
    })) ?? menu.items,
});

export const createMenuStore = (client: StudioClient) => {
  const listeners = new Set<() => void>();
  /** `menuId` is null for a reorder, which concerns every menu. */
  const operations = new Set<{ menuId: string | null; done: Promise<void> }>();

  const refresh = () => {
    const running = [...operations];
    state = {
      drafts: autosave.getDrafts(),
      renaming: running.some(({ menuId }) => menuId !== null),
      reordering: running.some(({ menuId }) => menuId === null),
    };
    listeners.forEach(listener => listener());
  };

  const findMenu = (menuId: string) => {
    const snapshot = client.getSnapshot();
    return snapshot.connection === 'connecting'
      ? undefined
      : snapshot.menus.find(({ id }) => id === menuId);
  };

  const describeFailure = (menuId: string, message: string) =>
    `選單「${findMenu(menuId)?.name ?? menuId}」沒有儲存，${message}`;

  const autosave = createAutosave<MenuEdits>(client, {
    storageKey: 'studio-menu-edits',
    isEdits: isMenuEdits,
    acceptsEdits: (menuId, _, { menus }) =>
      menus.some(({ id }) => id === menuId),
    merge: (edits, changes) => ({ ...edits, ...changes }),
    onChange: refresh,
    save: async (menuId, edits) => {
      const menu = findMenu(menuId);
      if (!menu) return;
      const { draw, items } = menu;
      await client.saveMenu(menuId, { draw, items, ...edits });
    },
  });

  let state: MenuState = {
    drafts: autosave.getDrafts(),
    renaming: false,
    reordering: false,
  };

  const track = (menuId: string | null, done: Promise<void>) => {
    const operation = { menuId, done };
    operations.add(operation);
    refresh();
    return done.finally(() => {
      operations.delete(operation);
      refresh();
    });
  };

  const flushAll = () => {
    for (const menuId of autosave.getDrafts().keys()) {
      autosave.flushInBackground(menuId);
    }
  };

  return {
    change: autosave.change,
    describeFailure,
    getState: () => state,
    retrySave: flushAll,
    duplicate: async (menuId: string) => {
      // A failed rename leaves the old name, which the copy can take.
      await Promise.allSettled(
        [...operations]
          .filter(operation => operation.menuId === menuId)
          .map(({ done }) => done)
      );
      await autosave.flush(menuId);
      return client.duplicateMenu(menuId);
    },
    remove: (menuId: string) => client.deleteMenu(menuId),
    rename: (menuId: string, name: string) =>
      track(menuId, client.renameMenu(menuId, name)),
    reorder: (menuIds: string[]) => track(null, client.reorderMenus(menuIds)),
    /** Rejects with a message that names the menu. */
    saveBeforeSubmit: async (menuIds: string[]) => {
      for (const { done, menuId } of [...operations]) {
        if (menuId !== null && !menuIds.includes(menuId)) continue;
        await done.catch((error: Error) => {
          throw new Error(
            menuId === null
              ? `選單的順序沒有儲存，${error.message}`
              : describeFailure(menuId, error.message)
          );
        });
      }
      for (const menuId of menuIds) {
        await autosave.flush(menuId).catch((error: Error) => {
          throw new Error(describeFailure(menuId, error.message));
        });
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

export type MenuStore = ReturnType<typeof createMenuStore>;
