'use client';

import { cn } from 'cn';
import { XIcon } from 'lucide-react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { Toast as ToastPrimitive } from 'radix-ui';
import { useLayoutEffect, useRef, useState } from 'react';

import type { ComponentProps } from 'react';

import IconButton from '@tod-workspace/ui/components/IconButton';

import { useMotionToast } from './useMotionToast';

export interface MotionToastProps extends Omit<
  ComponentProps<typeof ToastPrimitive.Root>,
  'asChild' | 'defaultOpen' | 'forceMount'
> {
  open: boolean;
}

interface ToastItemProps extends Omit<MotionToastProps, 'open'> {}

const ToastItem = ({ children, className, ...props }: ToastItemProps) => {
  const isPresent = useIsPresent();
  const toastRef = useRef<HTMLLIElement>(null);
  const { previousFocusRef } = useMotionToast();

  // Radix stops listening for focus and pointer leaving once the last toast unmounts,
  // so both have to leave when the exit starts or the next toast stays paused.
  useLayoutEffect(() => {
    const toast = toastRef.current;
    const viewport = toast?.parentElement;
    if (isPresent || !toast || !viewport) return;

    if (viewport.querySelector('[data-slot="motion-toast"]:not([inert])')) {
      if (toast.contains(document.activeElement)) viewport.focus();
      return;
    }
    if (!viewport.contains(document.activeElement)) return;

    previousFocusRef.current?.focus({ preventScroll: true });
    // The previous element may be gone or disabled by now.
    if (viewport.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
  }, [isPresent, previousFocusRef]);

  return (
    <ToastPrimitive.Root asChild forceMount open={isPresent} {...props}>
      <motion.li
        ref={toastRef}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className={cn(
          'pointer-events-auto relative grid gap-1 rounded-lg bg-popover p-4 pr-10 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-[translate] data-[swipe=end]:translate-x-(--radix-toast-swipe-end-x) data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x)',
          className
        )}
        data-slot='motion-toast'
        exit={{
          opacity: 0,
          scale: 0.95,
          transition: { duration: 0.15, ease: 'easeIn' },
        }}
        inert={!isPresent}
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        transition={{ bounce: 0.2, duration: 0.35, type: 'spring' }}
      >
        {children}
        <ToastPrimitive.Close asChild data-slot='motion-toast-close'>
          <IconButton
            aria-label='Close'
            className='absolute top-2 right-2'
            size='sm'
            variant='ghost'
          >
            <XIcon />
          </IconButton>
        </ToastPrimitive.Close>
      </motion.li>
    </ToastPrimitive.Root>
  );
};

const MotionToast = ({ open, ...props }: MotionToastProps) => {
  const [presence, setPresence] = useState({ key: 0, open });

  // Reopening during the exit needs a new Root: a revived one keeps its spent timer and swipe offset.
  if (open !== presence.open) setPresence({ key: presence.key + 1, open });

  return (
    <AnimatePresence>
      {open && <ToastItem key={presence.key} {...props} />}
    </AnimatePresence>
  );
};

export default MotionToast;
