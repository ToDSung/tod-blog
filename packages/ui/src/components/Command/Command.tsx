'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandProps extends ComponentProps<typeof CommandPrimitive> {}

const Command = ({ className, ...props }: CommandProps) => {
  return (
    <CommandPrimitive
      className={cn(
        'flex size-full flex-col overflow-hidden rounded-xl bg-popover p-1 text-popover-foreground ring-1 ring-foreground/10',
        className
      )}
      data-slot='command'
      {...props}
    />
  );
};

export default Command;
