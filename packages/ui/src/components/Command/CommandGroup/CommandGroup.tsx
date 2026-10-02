'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface CommandGroupProps extends ComponentProps<
  typeof CommandPrimitive.Group
> {}

const CommandGroup = ({ className, ...props }: CommandGroupProps) => {
  return (
    <CommandPrimitive.Group
      className={cn(
        'overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-1.5 **:[[cmdk-group-heading]]:py-1 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:text-muted-foreground',
        className
      )}
      data-slot='command-group'
      {...props}
    />
  );
};

export default CommandGroup;
