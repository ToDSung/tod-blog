'use client';

import { useState } from 'react';

import type { DialogProps } from '@tod-workspace/ui/components/Dialog';

import Dialog from '@tod-workspace/ui/components/Dialog';

import { MotionDialogContext } from './useMotionDialog';

export interface MotionDialogProps extends DialogProps {}

const MotionDialog = ({
  defaultOpen = false,
  open,
  onOpenChange,
  ...props
}: MotionDialogProps) => {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = open ?? uncontrolledOpen;

  const handleOpenChange = (nextOpen: boolean) => {
    setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  return (
    <MotionDialogContext value={isOpen}>
      <Dialog
        defaultOpen={defaultOpen}
        open={open}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </MotionDialogContext>
  );
};

export default MotionDialog;
