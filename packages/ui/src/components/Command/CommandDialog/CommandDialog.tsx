'use client';

import type { DialogProps } from '@tod-workspace/ui/components/Dialog';

import Dialog, {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@tod-workspace/ui/components/Dialog';

export interface CommandDialogProps extends DialogProps {
  description?: string;
  title?: string;
}

const CommandDialog = ({
  children,
  description = 'Search for a command to run...',
  title = 'Command Palette',
  ...props
}: CommandDialogProps) => {
  return (
    <Dialog {...props}>
      <DialogContent
        className='top-1/3 translate-y-0 overflow-hidden p-0'
        showCloseButton={false}
      >
        <DialogHeader className='sr-only'>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
};

export default CommandDialog;
