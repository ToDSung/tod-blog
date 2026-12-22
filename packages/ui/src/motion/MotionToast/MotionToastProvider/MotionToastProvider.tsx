'use client';

import { Toast as ToastPrimitive } from 'radix-ui';
import { useEffect, useMemo, useRef } from 'react';

import type { ComponentProps } from 'react';

import { MotionToastContext } from '../useMotionToast';

export interface MotionToastProviderProps extends Omit<
  ComponentProps<typeof ToastPrimitive.Provider>,
  'swipeDirection'
> {}

const MotionToastProvider = ({
  children,
  ...props
}: MotionToastProviderProps) => {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLOListElement>(null);
  const contextValue = useMemo(() => ({ previousFocusRef }), []);

  useEffect(() => {
    // The region also holds the focus proxies that Tab passes through on its way in.
    const region = viewportRef.current?.closest<HTMLElement>('[role="region"]');
    if (!region) return;

    const rememberFocus = ({ relatedTarget }: FocusEvent) => {
      if (region.contains(relatedTarget as Node | null)) return;
      previousFocusRef.current = relatedTarget as HTMLElement | null;
    };
    // Toasts are portalled in, so their focus events never bubble here through React.
    region.addEventListener('focusin', rememberFocus);
    return () => region.removeEventListener('focusin', rememberFocus);
  }, []);

  return (
    <MotionToastContext value={contextValue}>
      <ToastPrimitive.Provider {...props}>
        {children}
        <ToastPrimitive.Viewport
          ref={viewportRef}
          className='pointer-events-none fixed right-4 bottom-4 z-100 flex w-89 max-w-[calc(100%-2rem)] flex-col gap-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
          data-slot='motion-toast-viewport'
        />
      </ToastPrimitive.Provider>
    </MotionToastContext>
  );
};

export default MotionToastProvider;
