'use client';

import Button from '@tod-workspace/ui/components/Button';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Switch from '@tod-workspace/ui/components/Switch';
import { cn } from 'cn';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from 'lucide-react';

import type { LoraMenu } from '@/api/types';

import Pane from '@/components/Pane';
import { notifyUnfinished } from '@/lib/feedback';

export interface MenuListProps {
  /** Null hides the switches. */
  appliedIds: string[] | null;
  description: string;
  menus: LoraMenu[];
  selectedId?: string;
  onAppliedChange?: (menuIds: string[]) => void;
  onSelect: (menuId: string) => void;
}

const MenuList = ({
  appliedIds,
  description,
  menus,
  selectedId,
  onAppliedChange,
  onSelect,
}: MenuListProps) => {
  return (
    <Pane
      footer={
        <Button variant='outline' onClick={notifyUnfinished}>
          <PlusIcon />
          新增選單
        </Button>
      }
      label='全部選單'
    >
      <div className='flex flex-col gap-1'>
        <h2 className='text-base font-semibold'>LoRA 選單</h2>
        <p className='text-[0.8rem] text-pretty text-muted-foreground'>
          {description}
        </p>
      </div>
      <ul className='-mx-2 flex flex-col gap-1'>
        {menus.map(({ draw, id, items, name }, index) => (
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
              type='button'
              onClick={() => onSelect(id)}
            >
              <span className='block truncate text-sm font-medium'>{name}</span>
              <span className='block text-xs text-muted-foreground'>
                開啟 {items.filter(item => item.enabled).length} 項，抽選{' '}
                {draw.count} 項
              </span>
            </button>
            <IconButton
              aria-label={`把「${name}」往前移`}
              disabled={index === 0}
              size='sm'
              variant='ghost'
              onClick={notifyUnfinished}
            >
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              aria-label={`把「${name}」往後移`}
              disabled={index === menus.length - 1}
              size='sm'
              variant='ghost'
              onClick={notifyUnfinished}
            >
              <ArrowDownIcon />
            </IconButton>
          </li>
        ))}
      </ul>
    </Pane>
  );
};

export default MenuList;
