'use client';

import { CheckIcon, CopyIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { IconButtonProps } from '@tod-workspace/ui/components/IconButton';
import type { MouseEvent } from 'react';

import IconButton from '@tod-workspace/ui/components/IconButton';

const COPIED_DURATION_MS = 2000;

export interface CopyButtonProps extends Omit<
  IconButtonProps,
  'aria-label' | 'children' | 'value'
> {
  'aria-label'?: string;
  value: string;
}

const CopyButton = ({
  'aria-label': ariaLabel = 'Copy',
  type = 'button',
  value,
  variant = 'ghost',
  onClick,
  ...props
}: CopyButtonProps) => {
  // 0 is idle; each successful copy bumps it, which restarts the revert timer.
  const [copyCount, setCopyCount] = useState(0);
  const copied = copyCount > 0;

  useEffect(() => {
    if (copyCount === 0) return;
    const timer = setTimeout(() => setCopyCount(0), COPIED_DURATION_MS);
    return () => clearTimeout(timer);
  }, [copyCount]);

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    try {
      await navigator.clipboard.writeText(value);
      setCopyCount(count => count + 1);
    } catch {
      // A refused write or a missing clipboard (insecure context) must not look like success.
    }
  };

  return (
    <IconButton
      aria-label={copied ? 'Copied' : ariaLabel}
      data-slot='copy-button'
      type={type}
      variant={variant}
      {...props}
      onClick={handleClick}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </IconButton>
  );
};

export default CopyButton;
