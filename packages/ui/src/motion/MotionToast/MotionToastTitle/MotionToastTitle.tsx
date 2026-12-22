'use client';

import { cn } from 'cn';
import { Toast as ToastPrimitive } from 'radix-ui';

import type { ComponentProps } from 'react';

export interface MotionToastTitleProps extends ComponentProps<
  typeof ToastPrimitive.Title
> {}

const MotionToastTitle = ({ className, ...props }: MotionToastTitleProps) => {
  return (
    <ToastPrimitive.Title
      className={cn('font-medium', className)}
      data-slot='motion-toast-title'
      {...props}
    />
  );
};

export default MotionToastTitle;
