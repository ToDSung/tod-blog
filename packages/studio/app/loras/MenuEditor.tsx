'use client';

import Button from '@tod-workspace/ui/components/Button';
import Field, { FieldLabel } from '@tod-workspace/ui/components/Field';
import Select, {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@tod-workspace/ui/components/Select';
import Spinner from '@tod-workspace/ui/components/Spinner';
import { cn } from 'cn';
import { useId, useRef } from 'react';
import { flushSync } from 'react-dom';

import type { LoraMenu, LoraMenuItem } from '@/api/types';
import type { DrawContext } from '@/app/loras/describeDraw';
import type { Rescan } from '@/app/loras/useRescan';

import AddLorasDialog from '@/app/loras/AddLorasDialog';
import { describeDraw } from '@/app/loras/describeDraw';
import MenuItemRow from '@/app/loras/MenuItemRow';
import MenuName from '@/app/loras/MenuName';
import NumberField from '@/components/NumberField';
import Pane from '@/components/Pane';
import { useAnnouncement } from '@/components/useAnnouncement';
import { LORA_RANGE } from '@/lib/numbers';
import { useMenus } from '@/state/useMenus';
import { itemLabels } from '@/steps/settings/menus/itemLabels';

export interface MenuEditorProps extends Pick<
  DrawContext,
  'appliedIds' | 'batchName' | 'group' | 'stage'
> {
  /** Whether a new menu or a copy is being made. */
  adding: boolean;
  deleting: boolean;
  menu: LoraMenu;
  naming: boolean;
  rescan: Rescan;
  onDelete: () => void;
  onDuplicate: () => void;
}

const MenuEditor = ({
  adding,
  appliedIds,
  batchName,
  deleting,
  group,
  menu,
  naming,
  rescan,
  stage,
  onDelete,
  onDuplicate,
}: MenuEditorProps) => {
  const { change, menus } = useMenus();
  const { draw, id: menuId, items } = menu;
  const { announce, announceMove, region } = useAnnouncement();
  const fieldId = useId();
  const labels = itemLabels(items);
  const listRef = useRef<HTMLUListElement>(null);
  const addId = `${fieldId}-add`;
  const removeId = (itemId: string) => `${fieldId}-remove-${itemId}`;
  const { text, warning } = describeDraw({
    appliedIds,
    batchName,
    group,
    menuId,
    menus,
    stage,
  });

  const changeItems = (next: LoraMenuItem[]) => change(menuId, { items: next });
  const changeDraw = (changes: Partial<LoraMenu['draw']>) =>
    change(menuId, { draw: { ...draw, ...changes } });

  const add = (loras: string[]) => {
    const added = loras.map(lora => ({
      id: crypto.randomUUID(),
      enabled: true,
      fileMissing: false,
      lora,
      weight: 1,
    }));
    flushSync(() => changeItems([...items, ...added]));
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
    announce(`已加入 ${loras.length} 個 LoRA`);
  };

  const move = (index: number, offset: -1 | 1) => {
    const next = [...items];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    changeItems(next);
    announceMove(index + offset + 1);
  };

  const remove = (index: number) => {
    const neighbour = items[index + 1] ?? items[index - 1];
    flushSync(() => changeItems(items.toSpliced(index, 1)));
    document
      .getElementById(neighbour ? removeId(neighbour.id) : addId)
      ?.focus();
  };

  const drawFields = [
    { key: 'count', label: '抽選數量', min: 0, step: 1 },
    { key: 'minMultiplier', label: '權重倍率下限', step: 0.1, ...LORA_RANGE },
    { key: 'maxMultiplier', label: '權重倍率上限', step: 0.1, ...LORA_RANGE },
  ] as const;

  return (
    <Pane label='選單內容'>
      <div className='flex shrink-0 items-start gap-2'>
        <MenuName menu={menu} naming={naming} readOnly={adding} />
        <Button
          className='ml-auto'
          disabled={adding || deleting}
          variant='ghost'
          onClick={onDuplicate}
        >
          複製
        </Button>
        <Button
          disabled={adding || deleting}
          variant='destructive'
          onClick={onDelete}
        >
          刪除
        </Button>
      </div>

      <div
        className={cn(
          'flex flex-col gap-3',
          items.length > 5 ? 'min-h-72' : 'shrink-0'
        )}
      >
        {items.length === 0 ? (
          <p className='text-sm text-muted-foreground'>這份選單還沒有 LoRA。</p>
        ) : (
          <ul
            ref={listRef}
            aria-label='項目'
            className='-m-1 flex min-h-0 flex-col gap-1 overflow-y-auto p-1'
          >
            {items.map((item, index) => (
              <MenuItemRow
                key={item.id}
                isFirst={index === 0}
                isLast={index === items.length - 1}
                item={item}
                label={labels[index]}
                removeId={removeId(item.id)}
                onChange={changes =>
                  changeItems(items.with(index, { ...item, ...changes }))
                }
                onMove={offset => move(index, offset)}
                onRemove={() => remove(index)}
              />
            ))}
          </ul>
        )}
        {region}
        <div className='flex shrink-0 items-center gap-2'>
          <AddLorasDialog
            present={items.map(({ lora }) => lora)}
            triggerId={addId}
            onAdd={add}
          />
          <Button
            aria-disabled={rescan.running}
            variant='ghost'
            onClick={rescan.start}
          >
            重新掃描
          </Button>
          <p
            className='flex min-w-0 items-center gap-1.5 text-[0.8rem] text-muted-foreground'
            role='status'
          >
            {rescan.running && (
              <>
                <Spinner aria-hidden className='size-3.5 shrink-0' />
                正在掃描 LoRA 資料夾…
              </>
            )}
            {!rescan.running && !rescan.error && rescan.result}
          </p>
          {rescan.error && (
            <p className='text-[0.8rem] text-destructive' role='alert'>
              沒有掃描完成：{rescan.error}
            </p>
          )}
        </div>
      </div>

      <section
        aria-labelledby={`${fieldId}-draw`}
        className='flex shrink-0 flex-col gap-3'
      >
        <h2 className='text-base font-semibold' id={`${fieldId}-draw`}>
          隨機抽選
        </h2>
        <div className='grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)] gap-3'>
          {drawFields.map(({ key, label, step, ...limits }) => (
            <Field key={key}>
              <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
              <NumberField
                id={`${fieldId}-${key}`}
                label={label}
                step={step}
                value={draw[key]}
                onValueChange={value => changeDraw({ [key]: value })}
                {...limits}
              />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor={`${fieldId}-scope`}>候選範圍</FieldLabel>
            <Select
              value={draw.scope}
              onValueChange={(scope: LoraMenu['draw']['scope']) =>
                changeDraw({ scope })
              }
            >
              <SelectTrigger className='min-w-0' id={`${fieldId}-scope`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='own'>這份選單</SelectItem>
                <SelectItem value='ownAndPrevious'>
                  這份選單與排在它前面的選單
                </SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div className='flex max-w-[40ic] flex-col gap-1 text-[0.8rem] leading-relaxed text-pretty'>
          {text && <p className='text-muted-foreground'>{text}</p>}
          <p className={warning ? 'text-warning' : 'sr-only'} role='status'>
            {warning}
          </p>
        </div>
      </section>
    </Pane>
  );
};

export default MenuEditor;
