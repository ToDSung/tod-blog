'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandSeparatorProps extends ComponentProps<
  typeof CommandPrimitive.Separator
> {}

const CommandSeparator = ({ className, ...props }: CommandSeparatorProps) => {
  return (
    <CommandPrimitive.Separator
      className={cn('pointer-events-none -mx-1 h-px bg-border', className)}
      data-slot='command-separator'
      {...props}
    />
  );
};

export default CommandSeparator;
