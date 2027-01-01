'use client';

import Input from '@tod-workspace/ui/components/Input';
import { cn } from 'cn';
import { useState } from 'react';

export interface NumberFieldProps {
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  max?: number;
  min?: number;
  /** A whole step also means that only whole numbers are valid. */
  step?: number;
  value: number;
  onValueChange: (value: number) => void;
}

/** Reports valid numbers only, and keeps any other text until it loses focus. */
const NumberField = ({
  className,
  disabled = false,
  max = Infinity,
  min = -Infinity,
  step = 1,
  value,
  onValueChange,
  ...props
}: NumberFieldProps) => {
  const [text, setText] = useState<string | null>(null);
  // A disabled input never fires `blur`.
  if (disabled && text !== null) setText(null);

  const handleChange = (nextText: string) => {
    setText(nextText);
    const next = Number(nextText);
    const valid =
      nextText.trim() !== '' &&
      (Number.isInteger(step)
        ? Number.isSafeInteger(next)
        : Number.isFinite(next)) &&
      next >= min &&
      next <= max;
    if (valid) onValueChange(next);
  };

  return (
    <Input
      className={cn('min-w-0 tabular-nums', className)}
      disabled={disabled}
      max={Number.isFinite(max) ? max : undefined}
      min={Number.isFinite(min) ? min : undefined}
      step={step}
      type='number'
      value={text ?? value}
      onBlur={() => setText(null)}
      onChange={event => handleChange(event.target.value)}
      {...props}
    />
  );
};

export default NumberField;
