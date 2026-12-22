'use client';

import { createContext, use } from 'react';

export interface MotionTabsContextValue {
  indicatorId: string;
  value: string | undefined;
}

export const MotionTabsContext = createContext<MotionTabsContextValue | null>(
  null
);

export const useMotionTabs = (): MotionTabsContextValue => {
  const context = use(MotionTabsContext);
  if (!context) {
    throw new Error('useMotionTabs must be used within <MotionTabs>');
  }
  return context;
};
