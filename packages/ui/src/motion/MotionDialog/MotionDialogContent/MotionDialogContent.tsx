'use client';

import { cn } from 'cn';
import { XIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog as DialogPrimitive } from 'radix-ui';

import type { ComponentProps } from 'react';

import IconButton from '@tod-workspace/ui/components/IconButton';

import { useMotionDialog } from '../useMotionDialog';

export interface MotionDialogContentProps extends Omit<
  ComponentProps<typeof DialogPrimitive.Content>,
  'asChild' | 'forceMount'
> {}

const MotionDialogContent = ({
  children,
  className,
  ...props
}: MotionDialogContentProps) => {
  const open = useMotionDialog();

  return (
    <AnimatePresence>
      {open && (
        <DialogPrimitive.Portal forceMount>
          <DialogPrimitive.Overlay asChild>
            <motion.div
              animate={{ opacity: 1 }}
              className='fixed inset-0 z-50 bg-black/50'
              data-slot='motion-dialog-overlay'
              exit={{
                opacity: 0,
                transition: { duration: 0.15, ease: 'easeIn' },
              }}
              initial={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            />
          </DialogPrimitive.Overlay>
          <DialogPrimitive.Content asChild {...props}>
            <motion.div
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className={cn(
                'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none sm:max-w-sm',
                className
              )}
              data-slot='motion-dialog-content'
              exit={{
                opacity: 0,
                scale: 0.95,
                transition: { duration: 0.15, ease: 'easeIn' },
                y: 8,
              }}
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              transition={{ bounce: 0.2, duration: 0.35, type: 'spring' }}
            >
              {children}
              <DialogPrimitive.Close asChild data-slot='dialog-close'>
                <IconButton
                  aria-label='Close'
                  className='absolute top-2 right-2'
                  size='sm'
                  variant='ghost'
                >
                  <XIcon />
                </IconButton>
              </DialogPrimitive.Close>
            </motion.div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      )}
    </AnimatePresence>
  );
};

export default MotionDialogContent;
