'use client';

import Input from '@tod-workspace/ui/components/Input';
import { cn } from 'cn';
import { useEffect, useId, useRef, useState } from 'react';

import type { NumberRange } from '@/lib/numbers';

import { describeProblem } from '@/lib/numbers';
import { useStudio } from '@/state/StudioProvider';

export interface NumberFieldProps extends NumberRange {
  /** When the label alone does not tell the field from others. */
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  /** Names the field for screen readers and in the reason for a refusal. */
  label: string;
  value: number;
  onValueChange: (value: number) => void;
}

/**
 * Reports valid numbers only. An invalid text stays, with the reason, while the
 * value from before the edit counts. No batch can be submitted until the text is
 * corrected or the field goes away.
 */
const NumberField = ({
  above,
  'aria-label': ariaLabel,
  className,
  disabled = false,
  id,
  label,
  max,
  min,
  step = 1,
  value,
  onValueChange,
}: NumberFieldProps) => {
  const { draftStore } = useStudio();
  const [edit, setEdit] = useState<{
    startValue: number;
    text: string;
  } | null>(null);
  const [wasLeft, setWasLeft] = useState(false);
  const [knownValue, setKnownValue] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const problemId = useId();

  const range = { above, max, min, step };
  const problem = edit && describeProblem(label, edit.text, range);
  const visibleProblem = wasLeft ? problem : null;

  const reset = () => {
    setEdit(null);
    setWasLeft(false);
  };

  // Something else changed the value, such as a slider.
  if (value !== knownValue) {
    setKnownValue(value);
    reset();
  }
  // A disabled input never fires `blur`.
  if (disabled && edit) reset();

  useEffect(() => {
    const element = inputRef.current;
    if (!problem || !element) return;
    return draftStore.addProblem({ element, reason: problem });
  }, [draftStore, problem]);

  const handleChange = (text: string) => {
    const startValue = edit?.startValue ?? value;
    const valid = describeProblem(label, text, range) === null;
    const nextValue = valid ? Number(text) : startValue;
    setEdit({ startValue, text });
    if (valid) setWasLeft(false);
    if (nextValue === value) return;
    setKnownValue(nextValue);
    onValueChange(nextValue);
  };

  return (
    <div className='relative flex w-full min-w-0 flex-col gap-1'>
      <Input
        ref={inputRef}
        aria-describedby={visibleProblem ? problemId : undefined}
        aria-invalid={visibleProblem !== null}
        aria-label={ariaLabel ?? label}
        className={cn('min-w-0 tabular-nums', className)}
        disabled={disabled}
        id={id}
        max={max}
        min={min}
        step={step}
        type='number'
        value={edit?.text ?? value}
        onBlur={() => (problem ? setWasLeft(true) : reset())}
        onChange={event => handleChange(event.target.value)}
      />
      <p
        aria-live='polite'
        className={
          visibleProblem
            ? 'text-xs leading-4 font-normal text-pretty text-destructive'
            : 'sr-only'
        }
        id={problemId}
      >
        {visibleProblem}
      </p>
    </div>
  );
};

export default NumberField;
