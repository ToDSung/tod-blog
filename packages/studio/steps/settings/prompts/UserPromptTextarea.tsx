'use client';

import Button from '@tod-workspace/ui/components/Button';
import { FieldError } from '@tod-workspace/ui/components/Field';
import Textarea from '@tod-workspace/ui/components/Textarea';
import { cn } from 'cn';
import { useId, useLayoutEffect, useRef } from 'react';

import type { PromptCheck } from '@/steps/settings/prompts/usePromptCheck';

/** The mark lies behind its character only if both layers wrap alike, so both keep a scrollbar gutter. */
const TEXT_LAYOUT =
  'leading-relaxed [text-autospace:normal] [scrollbar-gutter:stable]';

export interface UserPromptTextareaProps {
  check: PromptCheck;
  disabled: boolean;
  id: string;
  value: string;
  onValueChange: (value: string) => void;
}

const UserPromptTextarea = ({
  check,
  disabled,
  id,
  value,
  onValueChange,
}: UserPromptTextareaProps) => {
  const { current, draw, invalid } = check;
  const errorId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const error = current ? invalid : null;

  const followScroll = () => {
    if (layerRef.current && textareaRef.current) {
      layerRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  // The mark can appear, or the text change, while the field is already scrolled.
  useLayoutEffect(followScroll);

  /** The button goes away when the error does. */
  const checkAgain = () => {
    textareaRef.current?.focus({ preventScroll: true });
    draw();
  };

  const goToError = () => {
    const textarea = textareaRef.current;
    const mark = markRef.current;
    if (!error || !textarea || !mark) return;
    textarea.scrollIntoView({ block: 'nearest' });
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(error.position, error.position + 1);
    textarea.scrollTop = mark.offsetTop - textarea.clientHeight / 2;
    followScroll();
  };

  return (
    <>
      <div className='relative'>
        {error && (
          <div
            ref={layerRef}
            aria-hidden
            className={cn(
              'pointer-events-none absolute inset-0 overflow-hidden border border-transparent px-2.5 py-2 text-base wrap-break-word whitespace-pre-wrap text-transparent md:text-sm',
              TEXT_LAYOUT
            )}
          >
            {value.slice(0, error.position)}
            <mark
              ref={markRef}
              className='rounded-xs bg-destructive text-transparent ring-2 ring-destructive'
            >
              {value.slice(error.position, error.position + 1)}
            </mark>
            {/* The textarea has a line after a final line break, and this layer needs it too. */}
            {`${value.slice(error.position + 1)} `}
          </div>
        )}
        <Textarea
          ref={textareaRef}
          aria-describedby={invalid ? errorId : undefined}
          aria-invalid={invalid !== null}
          className={cn('relative max-h-40 min-h-32 resize-none', TEXT_LAYOUT)}
          disabled={disabled}
          id={id}
          value={value}
          onChange={event => onValueChange(event.target.value)}
          onScroll={followScroll}
        />
      </div>
      {invalid && (
        <div className='flex min-h-7 flex-wrap items-center gap-2'>
          {error ? (
            <>
              <FieldError id={errorId}>
                第 {[...value.slice(0, error.position)].length + 1} 個字：
                {error.message}。
              </FieldError>
              <Button size='sm' variant='outline' onClick={goToError}>
                移到錯誤位置
              </Button>
              <Button size='sm' variant='ghost' onClick={checkAgain}>
                重新檢查
              </Button>
            </>
          ) : (
            <p className='text-xs leading-4 text-muted-foreground' id={errorId}>
              提示詞已修改，還沒重新檢查語法。
            </p>
          )}
        </div>
      )}
    </>
  );
};

export default UserPromptTextarea;
