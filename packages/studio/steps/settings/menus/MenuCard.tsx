'use client';

import Badge from '@tod-workspace/ui/components/Badge';
import Button from '@tod-workspace/ui/components/Button';
import IconButton from '@tod-workspace/ui/components/IconButton';
import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';
import { XIcon } from 'lucide-react';
import Link from 'next/link';

import type { LoraMenu, LoraMenuItem } from '@/api/types';

import MoveButtons from '@/components/MoveButtons';
import { itemLabels } from '@/steps/settings/menus/itemLabels';

const missingNote = (items: LoraMenuItem[]) => {
  const missing = items.filter(({ fileMissing }) => fileMissing);
  if (missing.length === 0) return null;
  return missing.some(({ enabled }) => enabled)
    ? {
        blocks: true,
        text: '開啟的項目缺少檔案，不能開始生圖。請關閉或移除這個項目。',
      }
    : { blocks: false, text: '關閉的項目缺少檔案，不會被抽中。' };
};

const ITEMS_CLASS = '-mx-1 -mt-1 max-h-52 gap-1.5 overflow-y-auto p-1';

interface ItemTextProps {
  item: LoraMenuItem;
  label: string;
}

const ItemText = ({ item, label }: ItemTextProps) => (
  <>
    <span className='min-w-0 wrap-anywhere'>
      {label} {item.weight}
    </span>
    {item.fileMissing && (
      <span className='shrink-0 font-sans font-medium'>缺少檔案</span>
    )}
  </>
);

export interface MenuCardControls {
  disabled: boolean;
  orderDisabled: boolean;
  removeId: string;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  onToggle: (items: LoraMenuItem[]) => void;
}

export interface MenuCardProps {
  /** Without controls, the card only shows the menu. */
  controls?: MenuCardControls;
  /** Null when the menu is not in the library any more. */
  editHref: string | null;
  editId: string;
  isLast: boolean;
  menu: LoraMenu;
  place: number;
}

const MenuCard = ({
  controls,
  editHref,
  editId,
  isLast,
  menu,
  place,
}: MenuCardProps) => {
  const { draw, items, name } = menu;
  const labels = itemLabels(items);
  const note = controls && missingNote(items);

  return (
    <article
      aria-label={name}
      className='flex flex-col gap-2 rounded-lg bg-muted/50 px-3 py-2.5'
    >
      <div className='flex items-center gap-1'>
        <h3 className='truncate text-sm font-medium' title={name}>
          {place}. {name}
        </h3>
        <p className='flex-1 pl-1.5 text-[0.8rem] whitespace-nowrap text-muted-foreground'>
          抽選 {draw.count} 項
        </p>
        {controls && (
          <>
            <MoveButtons
              disabled={controls.disabled || controls.orderDisabled}
              isFirst={place === 1}
              isLast={isLast}
              label={`「${name}」`}
              onMove={controls.onMove}
            />
            <IconButton
              aria-label={`取消套用「${name}」`}
              disabled={controls.disabled}
              id={controls.removeId}
              size='sm'
              variant='ghost'
              onClick={controls.onRemove}
            >
              <XIcon />
            </IconButton>
          </>
        )}
        {editHref ? (
          <Button asChild size='sm' variant='outline'>
            <Link aria-label={`編輯「${name}」`} href={editHref} id={editId}>
              編輯
            </Link>
          </Button>
        ) : (
          <span className='px-2 text-[0.8rem] whitespace-nowrap text-muted-foreground'>
            已刪除
          </span>
        )}
      </div>
      {items.length === 0 && (
        <p className='text-[0.8rem] text-muted-foreground'>
          這份選單還沒有 LoRA。
        </p>
      )}
      {items.length > 0 && controls && (
        <ToggleGroup
          aria-label={`「${name}」的項目`}
          className={ITEMS_CLASS}
          disabled={controls.disabled}
          size='sm'
          type='multiple'
          value={items.filter(({ enabled }) => enabled).map(({ id }) => id)}
          variant='outline'
          onValueChange={(enabledIds: string[]) =>
            controls.onToggle(
              items.map(item => ({
                ...item,
                enabled: enabledIds.includes(item.id),
              }))
            )
          }
        >
          {items.map((item, index) => (
            <ToggleGroupItem
              key={item.id}
              className='h-auto! min-h-7 max-w-full py-0.5 text-left font-mono font-normal whitespace-normal'
              value={item.id}
            >
              <ItemText item={item} label={labels[index]} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
      {items.length > 0 && !controls && (
        <ul
          aria-label={`「${name}」的項目`}
          className={`flex flex-wrap ${ITEMS_CLASS}`}
        >
          {items.map((item, index) => (
            <li key={item.id} className='flex max-w-full'>
              <Badge
                className='h-auto min-h-6 max-w-full shrink rounded-lg font-mono font-normal whitespace-normal'
                variant={item.enabled ? 'secondary' : 'outline'}
              >
                <ItemText item={item} label={labels[index]} />
                <span className='shrink-0 font-sans text-muted-foreground'>
                  {item.enabled ? '開啟' : '關閉'}
                </span>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p
          className={`text-[0.8rem] text-pretty ${note.blocks ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {note.text}
        </p>
      )}
    </article>
  );
};

export default MenuCard;
