'use client';

import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import { cn } from 'cn';
import { useState } from 'react';

export interface PictureButtonProps {
  className?: string;
  name: string;
  src: string;
}

/** A picture that opens in a dialog, as large as the window allows. */
const PictureButton = ({ className, name, src }: PictureButtonProps) => {
  // Closes by itself when another picture takes the place of the opened one.
  const [openedSrc, setOpenedSrc] = useState<string | null>(null);

  return (
    <Dialog
      open={openedSrc === src}
      onOpenChange={open => setOpenedSrc(open ? src : null)}
    >
      <DialogTrigger asChild>
        <button
          aria-label={`放大${name}`}
          className={cn(
            'shrink-0 cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-card',
            className
          )}
          type='button'
        >
          <img alt='' className='size-full object-contain' src={src} />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className='flex h-[calc(100dvh-2rem)] flex-col gap-3 sm:max-w-[calc(100%-2rem)]'
        showCloseButton={false}
      >
        <div className='flex shrink-0 items-center gap-4'>
          <DialogTitle className='mr-auto min-w-0 truncate'>{name}</DialogTitle>
          <DialogClose asChild>
            <Button variant='outline'>關閉</Button>
          </DialogClose>
        </div>
        <img
          alt={name}
          className='min-h-0 w-full flex-1 object-contain'
          src={src}
        />
      </DialogContent>
    </Dialog>
  );
};

export default PictureButton;
