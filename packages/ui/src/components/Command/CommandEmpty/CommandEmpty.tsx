'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandEmptyProps extends ComponentProps<
  typeof CommandPrimitive.Empty
> {}

const CommandEmpty = ({ className, ...props }: CommandEmptyProps) => {
  return (
    <CommandPrimitive.Empty
      className={cn('py-6 text-center text-sm', className)}
      data-slot='command-empty'
      {...props}
    />
  );
};

export default CommandEmpty;
