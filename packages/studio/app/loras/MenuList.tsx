'use client';

import Button from '@tod-workspace/ui/components/Button';
import Switch from '@tod-workspace/ui/components/Switch';
import { cn } from 'cn';
import { PlusIcon } from 'lucide-react';

import type { LoraMenu } from '@/api/types';
import type { ReactNode } from 'react';

import MoveButtons from '@/components/MoveButtons';
import Pane from '@/components/Pane';
import { useAnnouncement } from '@/components/useAnnouncement';
import { useMenuOrder } from '@/state/useMenuOrder';

export interface MenuListProps {
  /** Null hides the switches. */
  appliedIds: string[] | null;
  creating: boolean;
  createId: string;
  description: string;
  menus: LoraMenu[];
  rowId: (menuId: string) => string;
  selectedId?: string;
  /** Chooses the stage that the switches are for. */
  stageToggle?: ReactNode;
  onAppliedChange?: (menuIds: string[]) => void;
  onCreate: () => void;
  onSelect: (menuId: string) => void;
}

const MenuList = ({
  appliedIds,
  createId,
  creating,
  description,
  menus,
  rowId,
  selectedId,
  stageToggle,
  onAppliedChange,
  onCreate,
  onSelect,
}: MenuListProps) => {
  const { movePast, reordering } = useMenuOrder();
  const { announceMove, region } = useAnnouncement();

  return (
    <Pane
      footer={
        <Button
          disabled={creating}
          id={createId}
          variant='outline'
          onClick={onCreate}
        >
          <PlusIcon />
          新增選單
        </Button>
      }
      label='全部選單'
    >
      <div className='flex flex-col gap-1'>
        <div className='flex items-center justify-between gap-2'>
          <h2 className='text-base font-semibold'>LoRA 選單</h2>
          {stageToggle}
        </div>
        <p className='text-[0.8rem] text-pretty text-muted-foreground'>
          {description}
        </p>
      </div>
      {menus.length === 0 && (
        <p className='text-sm text-muted-foreground'>
          還沒有選單。按下「新增選單」開始。
        </p>
      )}
      {region}
      <ul className='-mx-2 flex flex-col gap-1'>
        {menus.map(({ draw, id, items, name }, index) => {
          const missing = items.filter(item => item.fileMissing).length;
          return (
            <li
              key={id}
              className={cn(
                'flex items-center gap-1 rounded-lg px-2',
                id === selectedId ? 'bg-accent' : 'hover:bg-muted/50'
              )}
            >
              {appliedIds && (
                <Switch
                  aria-label={`套用「${name}」`}
                  checked={appliedIds.includes(id)}
                  onCheckedChange={checked =>
                    onAppliedChange?.(
                      checked
                        ? [...appliedIds, id]
                        : appliedIds.filter(menuId => menuId !== id)
                    )
                  }
                />
              )}
              <button
                aria-current={id === selectedId ? 'true' : undefined}
                className='min-w-0 flex-1 cursor-pointer rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring'
                id={rowId(id)}
                type='button'
                onClick={() => onSelect(id)}
              >
                <span className='line-clamp-2 text-sm font-medium wrap-anywhere'>
                  {name}
                </span>
                <span className='block text-xs text-muted-foreground'>
                  開啟 {items.filter(item => item.enabled).length} 項，抽選{' '}
                  {draw.count} 項
                </span>
                {missing > 0 && (
                  <span className='block text-xs text-destructive'>
                    {missing} 項缺少檔案
                  </span>
                )}
              </button>
              <MoveButtons
                disabled={reordering}
                isFirst={index === 0}
                isLast={index === menus.length - 1}
                label={`「${name}」`}
                onMove={offset =>
                  movePast(id, menus[index + offset].id, () =>
                    announceMove(index + offset + 1)
                  )
                }
              />
            </li>
          );
        })}
      </ul>
    </Pane>
  );
};

export default MenuList;
