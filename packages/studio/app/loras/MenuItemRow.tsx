'use client';

import IconButton from '@tod-workspace/ui/components/IconButton';
import Slider from '@tod-workspace/ui/components/Slider';
import Switch from '@tod-workspace/ui/components/Switch';
import { XIcon } from 'lucide-react';

import type { LoraMenuItem } from '@/api/types';

import LoraName from '@/app/loras/LoraName';
import MoveButtons from '@/components/MoveButtons';
import NumberField from '@/components/NumberField';
import { LORA_RANGE } from '@/lib/numbers';

const SLIDER_MIN = -1;
const SLIDER_MAX = 2;

export interface MenuItemRowProps {
  isFirst: boolean;
  isLast: boolean;
  item: LoraMenuItem;
  /** Names the controls. It is different for each item of the menu. */
  label: string;
  removeId: string;
  onChange: (changes: Partial<LoraMenuItem>) => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
}

const MenuItemRow = ({
  isFirst,
  isLast,
  item,
  label,
  removeId,
  onChange,
  onMove,
  onRemove,
}: MenuItemRowProps) => {
  const { enabled, fileMissing, lora, weight } = item;

  return (
    <li className='grid min-h-10 shrink-0 grid-cols-[2rem_minmax(0,1fr)_minmax(6rem,11rem)_5rem_auto] items-center gap-3'>
      <Switch
        aria-label={`開啟 ${label}`}
        checked={enabled}
        onCheckedChange={checked => onChange({ enabled: checked })}
      />
      <div className='min-w-0 py-1'>
        <LoraName lora={lora} />
        {fileMissing && (
          <p
            className={`text-xs text-pretty ${enabled ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {enabled
              ? '缺少檔案，套用的批次不能開始生圖'
              : '缺少檔案，不會被抽中'}
          </p>
        )}
      </div>
      <Slider
        aria-label={`${label} 的權重滑桿`}
        max={SLIDER_MAX}
        min={SLIDER_MIN}
        step={0.05}
        value={[Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, weight))]}
        onValueChange={([next]) => onChange({ weight: next })}
      />
      <NumberField
        aria-label={`${label} 的權重`}
        label='權重'
        step={0.05}
        value={weight}
        onValueChange={next => onChange({ weight: next })}
        {...LORA_RANGE}
      />
      <span className='flex'>
        <MoveButtons
          isFirst={isFirst}
          isLast={isLast}
          label={` ${label} `}
          onMove={onMove}
        />
        <IconButton
          aria-label={`移除 ${label}`}
          id={removeId}
          size='sm'
          variant='ghost'
          onClick={onRemove}
        >
          <XIcon />
        </IconButton>
      </span>
    </li>
  );
};

export default MenuItemRow;
