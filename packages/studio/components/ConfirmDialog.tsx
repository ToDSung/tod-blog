import AlertDialog, {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@tod-workspace/ui/components/AlertDialog';
import { useRef } from 'react';

import type { ButtonProps } from '@tod-workspace/ui/components/Button';

export interface ConfirmDialogProps {
  confirmLabel: string;
  description: string;
  open: boolean;
  /** Takes the focus after closing, instead of the element that had it before. */
  returnFocusId?: string;
  title: string;
  variant?: ButtonProps['variant'];
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}

const ConfirmDialog = ({
  confirmLabel,
  description,
  open,
  returnFocusId,
  title,
  variant,
  onConfirm,
  onOpenChange,
}: ConfirmDialogProps) => {
  const openerRef = useRef<Element>(null);

  // Radix only returns the focus to its own trigger, which this dialog does not have.
  const returnFocus = (event: Event) => {
    event.preventDefault();
    const target = returnFocusId
      ? document.getElementById(returnFocusId)
      : openerRef.current;
    if (target instanceof HTMLElement) target.focus();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        onCloseAutoFocus={returnFocus}
        onOpenAutoFocus={() => {
          openerRef.current = document.activeElement;
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>返回</AlertDialogCancel>
          <AlertDialogAction variant={variant} onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ConfirmDialog;
