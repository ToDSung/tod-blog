'use client';

import { cn } from 'cn';
import { Toast as ToastPrimitive } from 'radix-ui';

import type { ComponentProps } from 'react';

export interface MotionToastDescriptionProps extends ComponentProps<
  typeof ToastPrimitive.Description
> {}

const MotionToastDescription = ({
  className,
  ...props
}: MotionToastDescriptionProps) => {
  return (
    <ToastPrimitive.Description
      className={cn('text-muted-foreground', className)}
      data-slot='motion-toast-description'
      {...props}
    />
  );
};

export default MotionToastDescription;
