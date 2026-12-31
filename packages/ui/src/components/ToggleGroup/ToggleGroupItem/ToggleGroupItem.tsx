'use client';

import { cn } from 'cn';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';

import type { ComponentProps } from 'react';

export interface ToggleGroupItemProps extends ComponentProps<
  typeof ToggleGroupPrimitive.Item
> {}

const ToggleGroupItem = ({ className, ...props }: ToggleGroupItemProps) => {
  return (
    <ToggleGroupPrimitive.Item
      className={cn(
        "inline-flex items-center justify-center gap-1.5 border border-transparent text-sm font-medium whitespace-nowrap transition-all outline-none group-data-[size=sm]/toggle-group:gap-1 group-data-[size=sm]/toggle-group:text-[0.8rem] focus-visible:z-10 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 group-data-[size=sm]/toggle-group:[&_svg:not([class*='size-'])]:size-3.5",
        'group-data-[variant=default]/toggle-group:h-[calc(100%-1px)] group-data-[variant=default]/toggle-group:flex-1 group-data-[variant=default]/toggle-group:rounded-md group-data-[variant=default]/toggle-group:px-1.5 group-data-[variant=default]/toggle-group:text-foreground/64 group-data-[variant=default]/toggle-group:hover:text-foreground dark:group-data-[variant=default]/toggle-group:text-muted-foreground dark:group-data-[variant=default]/toggle-group:hover:text-foreground',
        'group-data-[variant=default]/toggle-group:data-[state=on]:bg-background group-data-[variant=default]/toggle-group:data-[state=on]:text-foreground group-data-[variant=default]/toggle-group:data-[state=on]:shadow-sm dark:group-data-[variant=default]/toggle-group:data-[state=on]:border-input dark:group-data-[variant=default]/toggle-group:data-[state=on]:bg-input/30 dark:group-data-[variant=default]/toggle-group:data-[state=on]:text-foreground dark:group-data-[variant=default]/toggle-group:data-[state=on]:focus-visible:border-ring',
        'group-data-[variant=outline]/toggle-group:h-8 group-data-[variant=outline]/toggle-group:rounded-lg group-data-[variant=outline]/toggle-group:border-input group-data-[variant=outline]/toggle-group:bg-clip-padding group-data-[variant=outline]/toggle-group:px-2.5 group-data-[variant=outline]/toggle-group:hover:bg-muted group-data-[variant=outline]/toggle-group:group-data-[size=lg]/toggle-group:h-9 group-data-[variant=outline]/toggle-group:group-data-[size=sm]/toggle-group:h-7 group-data-[variant=outline]/toggle-group:group-data-[size=sm]/toggle-group:rounded-[min(var(--radius-md),12px)] dark:group-data-[variant=outline]/toggle-group:bg-input/30 dark:group-data-[variant=outline]/toggle-group:hover:bg-input/50',
        'group-data-[variant=outline]/toggle-group:data-[state=on]:border-transparent group-data-[variant=outline]/toggle-group:data-[state=on]:bg-primary group-data-[variant=outline]/toggle-group:data-[state=on]:text-primary-foreground group-data-[variant=outline]/toggle-group:data-[state=on]:hover:bg-[color-mix(in_oklch,var(--primary),black_15%)] group-data-[variant=outline]/toggle-group:data-[state=on]:focus-visible:border-ring dark:group-data-[variant=outline]/toggle-group:data-[state=on]:bg-primary dark:group-data-[variant=outline]/toggle-group:data-[state=on]:hover:bg-[color-mix(in_oklch,var(--primary),black_15%)]',
        className
      )}
      data-slot='toggle-group-item'
      {...props}
    />
  );
};

export default ToggleGroupItem;
