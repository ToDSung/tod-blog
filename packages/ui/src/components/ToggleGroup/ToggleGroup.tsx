'use client';

import { cva } from 'class-variance-authority';
import { cn } from 'cn';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';

import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

const toggleGroupVariants = cva('group/toggle-group flex w-fit items-center', {
  variants: {
    variant: {
      default: 'rounded-lg bg-muted p-[3px]',
      outline: 'flex-wrap gap-2',
    },
    size: {
      sm: 'data-[variant=default]:h-7',
      md: 'data-[variant=default]:h-8',
      lg: 'data-[variant=default]:h-9',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'md',
  },
});

// An interface cannot extend the single/multiple union that Root's props are.
export type ToggleGroupProps = ComponentProps<
  typeof ToggleGroupPrimitive.Root
> &
  VariantProps<typeof toggleGroupVariants>;

const ToggleGroup = ({
  className,
  size = 'md',
  variant = 'default',
  ...props
}: ToggleGroupProps) => {
  return (
    <ToggleGroupPrimitive.Root
      className={cn(toggleGroupVariants({ variant, size, className }))}
      data-size={size}
      data-slot='toggle-group'
      data-variant={variant}
      {...props}
    />
  );
};

export default ToggleGroup;
