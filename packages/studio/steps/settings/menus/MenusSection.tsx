'use client';

import Button from '@tod-workspace/ui/components/Button';
import IconButton from '@tod-workspace/ui/components/IconButton';
import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import Link from 'next/link';

import type { Batch } from '@/api/types';

import { notifyUnfinished } from '@/lib/feedback';
import { useBatchDraft } from '@/state/useBatchDraft';
import { useMenus } from '@/state/useMenus';
import { lorasHref } from '@/state/useSelectedBatch';

export interface MenusSectionProps {
  batch: Batch;
}

const MenusSection = ({ batch }: MenusSectionProps) => {
  const { menus } = useMenus();
  const { change, editable, settings } = useBatchDraft(batch);
  const { menuIds } = settings;
  const applied =
    batch.appliedMenus ?? menus.filter(({ id }) => menuIds.includes(id));
  const others = menus.filter(
    menu => !applied.some(({ id }) => id === menu.id)
  );

  return (
    <section aria-label='LoRA 選單' className='flex flex-col gap-2.5'>
      <div className='flex items-center justify-between'>
        <h2 className='text-base font-semibold'>LoRA 選單</h2>
        <Button
          disabled={!editable}
          size='sm'
          variant='ghost'
          onClick={notifyUnfinished}
        >
          <PlusIcon />
          新增選單
        </Button>
      </div>

      {applied.length === 0 && (
        <p className='text-[0.8rem] text-muted-foreground'>
          這個批次沒有套用選單。
        </p>
      )}
      {applied.map(({ draw, id, items, name }, index) => (
        <article
          key={id}
          aria-label={name}
          className='flex flex-col gap-2 rounded-lg bg-muted/50 px-3 py-2.5'
        >
          <div className='flex items-center gap-1'>
            <h3 className='truncate text-sm font-medium'>
              {index + 1}. {name}
            </h3>
            <p className='flex-1 pl-1.5 text-[0.8rem] whitespace-nowrap text-muted-foreground'>
              抽選 {draw.count} 項
            </p>
            <IconButton
              aria-label={`把「${name}」往前移`}
              disabled={!editable || index === 0}
              size='sm'
              variant='ghost'
              onClick={notifyUnfinished}
            >
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              aria-label={`把「${name}」往後移`}
              disabled={!editable || index === applied.length - 1}
              size='sm'
              variant='ghost'
              onClick={notifyUnfinished}
            >
              <ArrowDownIcon />
            </IconButton>
            <IconButton
              aria-label={`取消套用「${name}」`}
              disabled={!editable}
              size='sm'
              variant='ghost'
              onClick={() =>
                change({ menuIds: menuIds.filter(menuId => menuId !== id) })
              }
            >
              <XIcon />
            </IconButton>
            {menus.some(menu => menu.id === id) ? (
              <Button asChild size='sm' variant='outline'>
                <Link
                  aria-label={`編輯「${name}」`}
                  href={lorasHref(batch.id, 'settings', id)}
                >
                  編輯
                </Link>
              </Button>
            ) : (
              <span className='px-2 text-[0.8rem] whitespace-nowrap text-muted-foreground'>
                已刪除
              </span>
            )}
          </div>
          {items.length > 0 && (
            <ToggleGroup
              aria-label={`「${name}」的項目`}
              className='gap-1.5'
              disabled={!editable}
              size='sm'
              type='multiple'
              value={items.filter(item => item.enabled).map(item => item.id)}
              variant='outline'
              onValueChange={notifyUnfinished}
            >
              {items.map(item => (
                <ToggleGroupItem
                  key={item.id}
                  className='font-mono font-normal'
                  value={item.id}
                >
                  {item.lora} {item.weight}
                  {item.fileMissing && (
                    <span className='font-sans text-destructive'>缺少檔案</span>
                  )}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        </article>
      ))}

      {others.length > 0 && (
        <div className='flex flex-wrap items-center gap-1.5'>
          <span className='mr-1 text-[0.8rem] text-muted-foreground'>
            未套用
          </span>
          {others.map(({ id, name }) => (
            <Button
              key={id}
              aria-label={`套用「${name}」`}
              disabled={!editable}
              size='sm'
              variant='outline'
              onClick={() => change({ menuIds: [...menuIds, id] })}
            >
              <PlusIcon />
              {name}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
};

export default MenusSection;
