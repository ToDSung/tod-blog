'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandListProps extends ComponentProps<
  typeof CommandPrimitive.List
> {}

const CommandList = ({ className, ...props }: CommandListProps) => {
  return (
    <CommandPrimitive.List
      className={cn(
        'no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none',
        className
      )}
      data-slot='command-list'
      {...props}
    />
  );
};

export default CommandList;
