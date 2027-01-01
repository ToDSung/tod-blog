'use client';

import Button from '@tod-workspace/ui/components/Button';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { Batch, LoraMenu } from '@/api/types';

import { describeDeletion } from '@/app/loras/describeDeletion';
import MenuEditor from '@/app/loras/MenuEditor';
import MenuList from '@/app/loras/MenuList';
import { useRescan } from '@/app/loras/useRescan';
import ConfirmDialog from '@/components/ConfirmDialog';
import SaveStatus from '@/components/SaveStatus';
import { applyEdits } from '@/state/draftStore';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { useMenus } from '@/state/useMenus';
import { usePendingOperation } from '@/state/usePendingOperation';
import {
  batchHref,
  lorasHref,
  useRequestedStep,
} from '@/state/useSelectedBatch';

export interface LoraLibraryProps {
  /** Null when the batch does not accept changes. */
  appliedIds?: string[] | null;
  batch?: Batch;
  onAppliedChange?: (menuIds: string[]) => void;
}

const LoraLibrary = ({
  appliedIds = null,
  batch,
  onAppliedChange,
}: LoraLibraryProps) => {
  const { client, draftStore } = useStudio();
  const { batches } = useSnapshot();
  const { duplicate, menus, remove } = useMenus();
  const { pending: adding, run: runAdding } = usePendingOperation();
  const { pending: removing, run: runRemoving } = usePendingOperation();
  const rescan = useRescan();
  const step = useRequestedStep(batch);
  const menuId = useSearchParams().get('menu');
  // The first menu opens by default, and stays open when the order changes.
  const [defaultId] = useState(menus.at(0)?.id);
  const menu =
    menus.find(({ id }) => id === menuId) ??
    menus.find(({ id }) => id === defaultId) ??
    menus.at(0);
  const fieldId = useId();
  const createId = `${fieldId}-create`;
  const rowId = (id: string) => `${fieldId}-menu-${id}`;
  const [namingId, setNamingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deletion, setDeletion] = useState<{
    description: string;
    menu: LoraMenu;
  } | null>(null);
  const [deletedFocusId, setDeletedFocusId] = useState<string>();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = (id?: string) => {
    // A late answer must not change the URL of the screen that the user went to.
    if (!mounted.current) return;
    setNamingId(null);
    window.history.replaceState(null, '', lorasHref(batch?.id, step, id));
  };

  const openNew = (id: string) => {
    open(id);
    setNamingId(id);
  };

  const askToDelete = (target: LoraMenu) => {
    // A batch that stored its menus keeps them, whatever happens to the library.
    const applying = batches.filter(other => {
      const { edits } = draftStore.getDraft(other.id);
      const { menuIds } = applyEdits(other, edits).settings;
      return other.appliedMenus === null && menuIds.includes(target.id);
    });
    setDeletion({
      menu: target,
      description: describeDeletion(applying.map(({ name }) => name)),
    });
    setDeletedFocusId(undefined);
    setConfirming(true);
  };

  const confirmDeletion = () => {
    if (!deletion) return;
    const { id } = deletion.menu;
    const index = menus.findIndex(other => other.id === id);
    const neighbour = menus[index + 1] ?? menus[index - 1];
    // The dialog closes in this same event, and must know by then where to return.
    flushSync(() =>
      setDeletedFocusId(neighbour ? rowId(neighbour.id) : createId)
    );
    runRemoving(async () => {
      await remove(id);
      const openId = new URLSearchParams(window.location.search).get('menu');
      if (openId === menuId || openId === id) open(neighbour?.id);
    });
  };

  const description = () => {
    if (appliedIds) return '由上到下依序套用，開關決定批次是否套用。';
    return batch
      ? '由上到下依序套用。批次不能修改設定，所以沒有開關。'
      : '由上到下依序套用。新增批次後，可以選擇要套用的選單。';
  };

  return (
    <main className='flex min-h-0 flex-1 flex-col gap-2.5 px-5 pb-4'>
      <div className='flex shrink-0 items-center justify-between gap-4 pt-1'>
        {batch ? (
          <Button asChild variant='outline'>
            <Link href={batchHref(batch.id, step)}>
              <ArrowLeftIcon />
              回到「{batch.name}」
            </Link>
          </Button>
        ) : (
          <p className='text-sm text-muted-foreground'>還沒有批次。</p>
        )}
        <SaveStatus batch={batch} />
      </div>
      <div className='grid min-h-0 flex-1 grid-cols-[21rem_minmax(0,52rem)] gap-4'>
        <MenuList
          appliedIds={appliedIds}
          createId={createId}
          creating={adding}
          description={description()}
          menus={menus}
          rowId={rowId}
          selectedId={menu?.id}
          onAppliedChange={onAppliedChange}
          onCreate={() => runAdding(() => client.createMenu().then(openNew))}
          onSelect={open}
        />
        {menu && (
          <MenuEditor
            key={menu.id}
            adding={adding}
            appliedIds={appliedIds}
            batchName={batch?.name}
            deleting={removing}
            menu={menu}
            naming={menu.id === namingId}
            rescan={rescan}
            onDelete={() => askToDelete(menu)}
            onDuplicate={() =>
              runAdding(() => duplicate(menu.id).then(openNew))
            }
          />
        )}
      </div>
      <ConfirmDialog
        confirmLabel='刪除'
        description={deletion?.description ?? ''}
        open={confirming}
        returnFocusId={deletedFocusId}
        title={`刪除「${deletion?.menu.name ?? ''}」？`}
        variant='destructive'
        onConfirm={confirmDeletion}
        onOpenChange={setConfirming}
      />
    </main>
  );
};

export default LoraLibrary;
