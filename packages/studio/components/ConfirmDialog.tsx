import AlertDialog, {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@tod-workspace/ui/components/AlertDialog';

import type { ButtonProps } from '@tod-workspace/ui/components/Button';

export interface ConfirmDialogProps {
  confirmLabel: string;
  description: string;
  open: boolean;
  title: string;
  variant?: ButtonProps['variant'];
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}

const ConfirmDialog = ({
  confirmLabel,
  description,
  open,
  title,
  variant,
  onConfirm,
  onOpenChange,
}: ConfirmDialogProps) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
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
