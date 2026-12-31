'use client';

import { cn } from 'cn';
import { UploadIcon, XIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef } from 'react';

import type { ChangeEvent, ComponentProps, ReactNode } from 'react';

import Button from '@tod-workspace/ui/components/Button';
import InputGroupIconButton from '@tod-workspace/ui/components/InputGroup/InputGroupIconButton';

const matchesAccept = (file: File, accept: string) =>
  accept
    .toLowerCase()
    .split(',')
    .map(token => token.trim())
    .some(token => {
      if (token.startsWith('.')) return file.name.toLowerCase().endsWith(token);
      if (token.endsWith('/*')) return file.type.startsWith(token.slice(0, -1));
      return file.type === token;
    });

export interface FileUploadProps extends Omit<
  ComponentProps<'input'>,
  'defaultValue' | 'multiple' | 'onChange' | 'size' | 'type' | 'value'
> {
  children: ReactNode;
  fileName?: string;
  removeLabel: string;
  onFileSelect: (file: File) => void;
  onRemove: () => void;
}

const FileUpload = ({
  accept,
  'aria-describedby': ariaDescribedBy,
  children,
  className,
  disabled,
  fileName,
  removeLabel,
  onFileSelect,
  onRemove,
  ...props
}: FileUploadProps) => {
  const fileNameId = useId();
  const labelRef = useRef<HTMLLabelElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const selected = Boolean(fileName);

  useLayoutEffect(() => {
    // The caller may swap the state after an upload, when focus is already elsewhere.
    const focusLost = document.activeElement === document.body;
    if (restoreFocus.current && focusLost) {
      (selected ? removeRef.current : labelRef.current?.control)?.focus();
    }
    restoreFocus.current = false;
  }, [selected]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // The browser fires no change event when the same file is picked again.
    input.value = '';
    // Browsers do not apply accept to dropped files.
    if (!file || (accept && !matchesAccept(file, accept))) return;
    restoreFocus.current = document.activeElement === input;
    onFileSelect(file);
  };

  const handleRemove = () => {
    restoreFocus.current = true;
    onRemove();
  };

  if (selected) {
    return (
      <div
        className={cn(
          'flex h-8 w-full items-center gap-1.5 rounded-lg border border-border bg-background pr-[0.325rem] pl-2.5 text-sm has-disabled:opacity-50 dark:border-input dark:bg-input/30',
          className
        )}
        data-slot='file-upload'
      >
        <span className='flex-1 truncate' id={fileNameId}>
          {fileName}
        </span>
        <InputGroupIconButton
          ref={removeRef}
          aria-describedby={[ariaDescribedBy, fileNameId]
            .filter(Boolean)
            .join(' ')}
          aria-label={removeLabel}
          className='disabled:opacity-100'
          disabled={disabled}
          onClick={handleRemove}
        >
          <XIcon />
        </InputGroupIconButton>
      </div>
    );
  }

  return (
    <Button
      asChild
      className={cn(
        'relative w-full has-focus-visible:border-ring has-focus-visible:ring-2 has-focus-visible:ring-ring/50 has-disabled:pointer-events-none has-disabled:opacity-50 dark:has-focus-visible:border-ring',
        className
      )}
      data-slot='file-upload'
      variant='outline'
    >
      <label ref={labelRef}>
        <UploadIcon />
        <span className='truncate'>{children}</span>
        <input
          accept={accept}
          aria-describedby={ariaDescribedBy}
          className='absolute -inset-px size-[calc(100%+2px)] opacity-0'
          disabled={disabled}
          type='file'
          {...props}
          onChange={handleChange}
        />
      </label>
    </Button>
  );
};

export default FileUpload;
