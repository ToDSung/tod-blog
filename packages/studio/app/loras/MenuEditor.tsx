'use client';

import Button from '@tod-workspace/ui/components/Button';
import Field, { FieldLabel } from '@tod-workspace/ui/components/Field';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Input from '@tod-workspace/ui/components/Input';
import Select, {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@tod-workspace/ui/components/Select';
import Slider from '@tod-workspace/ui/components/Slider';
import Switch from '@tod-workspace/ui/components/Switch';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useId } from 'react';

import type { LoraMenu } from '@/api/types';

import NumberField from '@/components/NumberField';
import Pane from '@/components/Pane';
import { notifyUnfinished } from '@/lib/feedback';

export interface MenuEditorProps {
  menu: LoraMenu;
}

const MenuEditor = ({ menu }: MenuEditorProps) => {
  const { draw, items, name } = menu;
  const fieldId = useId();
  const drawFields = [
    { key: 'count', label: '抽選數量', min: 0, step: 1, value: draw.count },
    { key: 'min', label: '權重倍率下限', step: 0.1, value: draw.minMultiplier },
    { key: 'max', label: '權重倍率上限', step: 0.1, value: draw.maxMultiplier },
  ];

  return (
    <Pane label='選單內容'>
      <div className='flex items-center gap-2'>
        <Input
          aria-label='選單名稱'
          className='max-w-64 font-medium'
          value={name}
          onChange={notifyUnfinished}
        />
        <Button className='ml-auto' variant='ghost' onClick={notifyUnfinished}>
          複製
        </Button>
        <Button variant='destructive' onClick={notifyUnfinished}>
          刪除
        </Button>
      </div>

      <div className='flex flex-col gap-3'>
        {items.length === 0 ? (
          <p className='text-sm text-muted-foreground'>這份選單還沒有 LoRA。</p>
        ) : (
          <ul aria-label='項目' className='flex flex-col gap-1'>
            {items.map(({ enabled, fileMissing, id, lora, weight }, index) => (
              <li
                key={id}
                className='grid min-h-10 grid-cols-[2rem_minmax(0,1fr)_minmax(6rem,11rem)_5rem_auto] items-center gap-3'
              >
                <Switch
                  aria-label={`開啟 ${lora}`}
                  checked={enabled}
                  onCheckedChange={notifyUnfinished}
                />
                <span className='truncate font-mono text-[0.8rem]'>
                  {lora}
                  {fileMissing && (
                    <span className='pl-2 font-sans text-destructive'>
                      缺少檔案
                    </span>
                  )}
                </span>
                <Slider
                  aria-label={`${lora} 的權重滑桿`}
                  max={2}
                  min={-1}
                  step={0.05}
                  value={[weight]}
                  onValueChange={notifyUnfinished}
                />
                <NumberField
                  aria-label={`${lora} 的權重`}
                  step={0.05}
                  value={weight}
                  onValueChange={notifyUnfinished}
                />
                <span className='flex'>
                  <IconButton
                    aria-label={`把 ${lora} 往前移`}
                    disabled={index === 0}
                    size='sm'
                    variant='ghost'
                    onClick={notifyUnfinished}
                  >
                    <ArrowUpIcon />
                  </IconButton>
                  <IconButton
                    aria-label={`把 ${lora} 往後移`}
                    disabled={index === items.length - 1}
                    size='sm'
                    variant='ghost'
                    onClick={notifyUnfinished}
                  >
                    <ArrowDownIcon />
                  </IconButton>
                  <IconButton
                    aria-label={`移除 ${lora}`}
                    size='sm'
                    variant='ghost'
                    onClick={notifyUnfinished}
                  >
                    <XIcon />
                  </IconButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className='flex gap-2'>
          <Button variant='outline' onClick={notifyUnfinished}>
            <PlusIcon />
            加入 LoRA
          </Button>
          <Button variant='ghost' onClick={notifyUnfinished}>
            重新掃描
          </Button>
        </div>
      </div>

      <section
        aria-labelledby={`${fieldId}-draw`}
        className='flex flex-col gap-3'
      >
        <h2 className='text-base font-semibold' id={`${fieldId}-draw`}>
          隨機抽選
        </h2>
        <div className='grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)] gap-3'>
          {drawFields.map(({ key, label, min, step, value }) => (
            <Field key={key}>
              <FieldLabel htmlFor={`${fieldId}-${key}`}>{label}</FieldLabel>
              <NumberField
                id={`${fieldId}-${key}`}
                min={min}
                step={step}
                value={value}
                onValueChange={notifyUnfinished}
              />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor={`${fieldId}-scope`}>候選範圍</FieldLabel>
            <Select value={draw.scope} onValueChange={notifyUnfinished}>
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
        <p className='text-[0.8rem] text-pretty text-muted-foreground'>
          {draw.count === 0
            ? '抽選數量是 0，只套用開啟的項目。'
            : '每張圖從關閉的項目抽選。權重為 0 的項目不會被抽中。'}
        </p>
      </section>
    </Pane>
  );
};

export default MenuEditor;
