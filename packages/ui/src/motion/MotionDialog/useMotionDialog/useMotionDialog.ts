'use client';

import { createContext, use } from 'react';

export const MotionDialogContext = createContext<boolean | null>(null);

export const useMotionDialog = (): boolean => {
  const open = use(MotionDialogContext);
  if (open === null) {
    throw new Error('useMotionDialog must be used within <MotionDialog>');
  }
  return open;
};
