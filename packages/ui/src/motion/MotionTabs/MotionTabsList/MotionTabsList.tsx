'use client';

import { cn } from 'cn';

import type { TabsListProps } from '@tod-workspace/ui/components/Tabs';

import { TabsList } from '@tod-workspace/ui/components/Tabs';

export interface MotionTabsListProps extends TabsListProps {}

const MotionTabsList = ({ className, ...props }: MotionTabsListProps) => {
  return (
    // Own stacking context: the sliding indicator stays under every tab label.
    <TabsList className={cn('isolate', className)} {...props} />
  );
};

export default MotionTabsList;
