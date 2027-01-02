'use client';

import { useSyncExternalStore } from 'react';

import { applyMenuEdits } from '@/state/menuStore';
import { useSnapshot, useStudio } from '@/state/StudioProvider';

/** The LoRA menus as the user edits them. Their edits are saved automatically. */
export const useMenus = () => {
  const { menuStore } = useStudio();
  const { loras, menus } = useSnapshot();
  const { drafts, renaming, reordering } = useSyncExternalStore(
    menuStore.subscribe,
    menuStore.getState,
    menuStore.getState
  );
  const failed = [...drafts].find(([, { error }]) => error !== null);

  return {
    change: menuStore.change,
    duplicate: menuStore.duplicate,
    hasUnsavedEdits: drafts.size > 0 || renaming || reordering,
    menus: menus.map(menu =>
      applyMenuEdits(menu, drafts.get(menu.id)?.edits ?? null, loras)
    ),
    remove: menuStore.remove,
    rename: menuStore.rename,
    renaming,
    reorder: menuStore.reorder,
    reordering,
    retrySave: menuStore.retrySave,
    saveError:
      failed?.[1].error != null
        ? menuStore.describeFailure(failed[0], failed[1].error)
        : null,
  };
};
