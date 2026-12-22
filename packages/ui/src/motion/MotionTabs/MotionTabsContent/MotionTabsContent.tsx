'use client';

import { motion } from 'motion/react';

import type { TabsContentProps } from '@tod-workspace/ui/components/Tabs';

import { TabsContent } from '@tod-workspace/ui/components/Tabs';

export interface MotionTabsContentProps extends Omit<
  TabsContentProps,
  'asChild' | 'forceMount'
> {}

const MotionTabsContent = ({ children, ...props }: MotionTabsContentProps) => {
  return (
    <TabsContent {...props}>
      <motion.div
        animate={{ opacity: 1, y: 0 }}
        initial={{ opacity: 0, y: 8 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    </TabsContent>
  );
};

export default MotionTabsContent;
