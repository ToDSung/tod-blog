'use client';

import Button from '@tod-workspace/ui/components/Button';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import type { Batch } from '@/api/types';

import MenuEditor from '@/app/loras/MenuEditor';
import MenuList from '@/app/loras/MenuList';
import SaveStatus from '@/components/SaveStatus';
import { useMenus } from '@/state/useMenus';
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
  const { menus } = useMenus();
  const step = useRequestedStep(batch);
  const menuId = useSearchParams().get('menu');
  const menu = menus.find(({ id }) => id === menuId) ?? menus.at(0);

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
          description={description()}
          menus={menus}
          selectedId={menu?.id}
          onAppliedChange={onAppliedChange}
          onSelect={id =>
            window.history.replaceState(
              null,
              '',
              lorasHref(batch?.id, step, id)
            )
          }
        />
        {menu && <MenuEditor key={menu.id} menu={menu} />}
      </div>
    </main>
  );
};

export default LoraLibrary;
