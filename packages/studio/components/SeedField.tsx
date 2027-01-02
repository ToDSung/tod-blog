'use client';

import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';
import { useId } from 'react';

import type { Seed } from '@/api/types';

import NumberField from '@/components/NumberField';
import { NUMBER_SETTINGS } from '@/lib/numbers';

// The images of a prompt count up from the seed.
const MAX_SEED =
  Number.MAX_SAFE_INTEGER - (NUMBER_SETTINGS.imagesPerPrompt.max - 1);

export interface SeedFieldProps {
  disabled: boolean;
  label: string;
  randomLabel: string;
  seed: Seed;
  onChange: (seed: Seed) => void;
}

const SeedField = ({
  disabled,
  label,
  randomLabel,
  seed,
  onChange,
}: SeedFieldProps) => {
  const labelId = useId();

  const changeMode = (mode: string) => {
    if (mode === 'random') onChange({ mode });
    if (mode === 'fixed') {
      onChange({ mode, value: Math.floor(Math.random() * 1_000_000) });
    }
  };

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <span className='text-[0.8rem] leading-snug font-medium' id={labelId}>
        {label}
      </span>
      <div className='flex items-start gap-2'>
        <ToggleGroup
          aria-labelledby={labelId}
          className='shrink-0'
          disabled={disabled}
          type='single'
          value={seed.mode}
          onValueChange={changeMode}
        >
          <ToggleGroupItem value='random'>{randomLabel}</ToggleGroupItem>
          <ToggleGroupItem value='fixed'>固定</ToggleGroupItem>
        </ToggleGroup>
        {seed.mode === 'fixed' && (
          <NumberField
            aria-label={`${label} 的值`}
            className='max-w-48'
            disabled={disabled}
            label={label}
            max={MAX_SEED}
            min={0}
            value={seed.value}
            onValueChange={value => onChange({ mode: 'fixed', value })}
          />
        )}
      </div>
    </div>
  );
};

export default SeedField;
