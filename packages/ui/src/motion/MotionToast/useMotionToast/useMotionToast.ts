'use client';

import { createContext, use } from 'react';

import type { RefObject } from 'react';

export interface MotionToastContextValue {
  previousFocusRef: RefObject<HTMLElement | null>;
}

export const MotionToastContext = createContext<MotionToastContextValue | null>(
  null
);

export const useMotionToast = (): MotionToastContextValue => {
  const context = use(MotionToastContext);
  if (!context) {
    throw new Error('useMotionToast must be used within <MotionToastProvider>');
  }
  return context;
};
