'use client';

import Button from '@tod-workspace/ui/components/Button';
import { PlusIcon } from 'lucide-react';
import { useId } from 'react';
import { flushSync } from 'react-dom';

import type { Batch } from '@/api/types';

import { useAnnouncement } from '@/components/useAnnouncement';
import { acceptsEdits } from '@/lib/batch';
import { applyEdits } from '@/state/draftStore';
import { useStudio } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useMenuOrder } from '@/state/useMenuOrder';
import { useMenus } from '@/state/useMenus';
import { usePendingOperation } from '@/state/usePendingOperation';
import { lorasHref } from '@/state/useSelectedBatch';
import MenuCard from '@/steps/settings/menus/MenuCard';

export interface MenusSectionProps {
  batch: Batch;
}

const MenusSection = ({ batch }: MenusSectionProps) => {
  const { client, draftStore } = useStudio();
  const { change: changeMenu, menus } = useMenus();
  const { change, editable, settings } = useBatchDraft(batch);
  const { movePast, reordering } = useMenuOrder();
  const { announceMove, region } = useAnnouncement();
  const { pending: creating, run } = usePendingOperation();
  const fieldId = useId();
  const createId = `${fieldId}-create`;
  const { menuIds } = settings;
  const locked = !acceptsEdits(batch.status);
  const applied =
    batch.appliedMenus ?? menus.filter(({ id }) => menuIds.includes(id));
  const others = menus.filter(
    menu => !applied.some(({ id }) => id === menu.id)
  );

  const controlId = (kind: 'apply' | 'edit' | 'remove', menuId: string) =>
    `${fieldId}-${kind}-${menuId}`;

  /** A pressed button that goes away leaves its focus to the one that undoes it. */
  const changeApplied = (nextIds: string[], nextFocusId?: string) => {
    flushSync(() => change({ menuIds: nextIds }));
    if (nextFocusId) document.getElementById(nextFocusId)?.focus();
  };

  const create = async () => {
    const menuId = await client.createMenu();
    const snapshot = client.getSnapshot();
    if (snapshot.connection === 'connecting') return;
    // The batch can be changed or sent before the answer arrives.
    const latest = snapshot.batches.find(({ id }) => id === batch.id);
    if (
      !latest ||
      !acceptsEdits(latest.status) ||
      draftStore.getSubmission(batch.id).running
    ) {
      return;
    }
    const { edits } = draftStore.getDraft(batch.id);
    const active = document.activeElement;
    const focusIsFree = active === document.body || active?.id === createId;
    changeApplied(
      [...applyEdits(latest, edits).settings.menuIds, menuId],
      focusIsFree ? controlId('edit', menuId) : undefined
    );
  };

  const note = () => {
    if (batch.appliedMenus) {
      return '這是開始生圖時存下的內容，之後修改選單不會影響這個批次。';
    }
    if (applied.length === 0) return '這個批次沒有套用選單。';
    return locked
      ? null
      : '切換項目或調整順序會修改選單本身，其他套用它而且還沒開始生圖的批次也會改變。';
  };

  return (
    <section aria-label='LoRA 選單' className='flex flex-col gap-2.5'>
      <div className='flex min-h-7 items-center justify-between'>
        <h2 className='text-base font-semibold'>LoRA 選單</h2>
        {!locked && (
          <Button
            disabled={!editable || creating}
            id={createId}
            size='sm'
            variant='ghost'
            onClick={() => run(create)}
          >
            <PlusIcon />
            新增選單
          </Button>
        )}
      </div>

      {region}
      {note() && (
        <p className='max-w-[40ic] text-[0.8rem] leading-relaxed text-pretty text-muted-foreground'>
          {note()}
        </p>
      )}
      {applied.map((menu, index) => {
        const { id } = menu;
        return (
          <MenuCard
            key={id}
            controls={
              locked
                ? undefined
                : {
                    disabled: !editable,
                    orderDisabled: reordering,
                    removeId: controlId('remove', id),
                    onMove: offset =>
                      movePast(id, applied[index + offset].id, () =>
                        announceMove(index + offset + 1)
                      ),
                    onRemove: () =>
                      changeApplied(
                        menuIds.filter(menuId => menuId !== id),
                        controlId('apply', id)
                      ),
                    onToggle: items => changeMenu(id, { items }),
                  }
            }
            editHref={
              menus.some(other => other.id === id)
                ? lorasHref(batch.id, 'settings', id)
                : null
            }
            editId={controlId('edit', id)}
            isLast={index === applied.length - 1}
            menu={menu}
            place={index + 1}
          />
        );
      })}

      {!locked && others.length > 0 && (
        <div className='flex flex-wrap items-center gap-1.5'>
          <span className='mr-1 text-[0.8rem] text-muted-foreground'>
            未套用
          </span>
          {others.map(({ id, name }) => (
            <Button
              key={id}
              aria-label={`套用「${name}」`}
              className='max-w-full shrink'
              disabled={!editable}
              id={controlId('apply', id)}
              size='sm'
              variant='outline'
              onClick={() =>
                changeApplied([...menuIds, id], controlId('remove', id))
              }
            >
              <PlusIcon />
              <span className='truncate'>{name}</span>
            </Button>
          ))}
        </div>
      )}
    </section>
  );
};

export default MenusSection;
