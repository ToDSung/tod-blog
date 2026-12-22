'use client';

import { cn } from 'cn';
import { motion } from 'motion/react';
import { Tabs as TabsPrimitive } from 'radix-ui';

import type { ComponentProps } from 'react';

import { useMotionTabs } from '../useMotionTabs';

export interface MotionTabsTriggerProps extends Omit<
  ComponentProps<typeof TabsPrimitive.Trigger>,
  'asChild'
> {}

const MotionTabsTrigger = ({
  children,
  className,
  value,
  ...props
}: MotionTabsTriggerProps) => {
  const { indicatorId, value: activeValue } = useMotionTabs();

  return (
    <TabsPrimitive.Trigger
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/64 transition-colors outline-none group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-active:text-foreground dark:text-muted-foreground dark:hover:text-foreground dark:data-active:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      data-slot='motion-tabs-trigger'
      value={value}
      {...props}
    >
      {activeValue === value && (
        <motion.span
          className={cn(
            'absolute -inset-px -z-10 rounded-md bg-background shadow-sm dark:border dark:border-input dark:bg-input/30',
            'group-data-[variant=line]/tabs-list:rounded-none group-data-[variant=line]/tabs-list:bg-foreground group-data-[variant=line]/tabs-list:shadow-none dark:group-data-[variant=line]/tabs-list:border-0 dark:group-data-[variant=line]/tabs-list:bg-foreground',
            'group-data-[variant=line]/tabs-list:group-data-horizontal/tabs:inset-x-0 group-data-[variant=line]/tabs-list:group-data-horizontal/tabs:top-auto group-data-[variant=line]/tabs-list:group-data-horizontal/tabs:bottom-[-5px] group-data-[variant=line]/tabs-list:group-data-horizontal/tabs:h-0.5',
            'group-data-[variant=line]/tabs-list:group-data-vertical/tabs:inset-y-0 group-data-[variant=line]/tabs-list:group-data-vertical/tabs:-right-1 group-data-[variant=line]/tabs-list:group-data-vertical/tabs:left-auto group-data-[variant=line]/tabs-list:group-data-vertical/tabs:w-0.5'
          )}
          data-slot='motion-tabs-indicator'
          layoutId={indicatorId}
          transition={{ bounce: 0.2, duration: 0.35, type: 'spring' }}
        />
      )}
      {children}
    </TabsPrimitive.Trigger>
  );
};

export default MotionTabsTrigger;
