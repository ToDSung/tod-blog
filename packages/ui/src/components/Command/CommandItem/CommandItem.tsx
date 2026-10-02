'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandItemProps extends ComponentProps<
  typeof CommandPrimitive.Item
> {}

const CommandItem = ({ className, ...props }: CommandItemProps) => {
  return (
    <CommandPrimitive.Item
      className={cn(
        "relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-selected:bg-accent data-selected:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-selected:*:[svg]:text-accent-foreground",
        className
      )}
      data-slot='command-item'
      {...props}
    />
  );
};

export default CommandItem;
