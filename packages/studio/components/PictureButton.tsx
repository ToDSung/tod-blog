'use client';

import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import Switch from '@tod-workspace/ui/components/Switch';
import { cn } from 'cn';
import { useId, useState } from 'react';

import type { CSSProperties } from 'react';

interface Picture {
  name: string;
  src: string;
}

const LargePicture = ({
  caption,
  name,
  src,
}: Picture & { caption: boolean }) => {
  return (
    <figure className='flex min-h-0 min-w-0 flex-1 flex-col gap-1.5'>
      <img
        alt={name}
        className='min-h-0 w-full flex-1 object-contain'
        src={src}
      />
      {caption && (
        <figcaption className='text-center text-[0.8rem] text-muted-foreground'>
          {name}
        </figcaption>
      )}
    </figure>
  );
};

export interface PictureButtonProps extends Picture {
  className?: string;
  /** Can be shown next to the picture. */
  comparison?: Picture;
  /** The name of the saved file. Without it, there is no download. */
  downloadName?: string;
  style?: CSSProperties;
  onOpen?: () => void;
}

/** A picture that opens in a dialog, as large as the window allows. */
const PictureButton = ({
  className,
  comparison,
  downloadName,
  name,
  src,
  style,
  onOpen,
}: PictureButtonProps) => {
  const [comparing, setComparing] = useState(false);
  // Closes by itself when another picture takes the place of the opened one.
  const [openedSrc, setOpenedSrc] = useState<string | null>(null);
  const switchId = useId();

  return (
    <Dialog
      open={openedSrc === src}
      onOpenChange={open => {
        setOpenedSrc(open ? src : null);
        if (open) onOpen?.();
      }}
    >
      <DialogTrigger asChild>
        <button
          aria-label={`放大${name}`}
          className={cn(
            'shrink-0 cursor-zoom-in overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-card',
            className
          )}
          style={style}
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
          {comparison && (
            <div className='flex shrink-0 items-center gap-2'>
              <Switch
                checked={comparing}
                id={switchId}
                onCheckedChange={setComparing}
              />
              <label className='text-[0.8rem] font-medium' htmlFor={switchId}>
                和{comparison.name}並排
              </label>
            </div>
          )}
          {downloadName && (
            <Button asChild variant='outline'>
              <a download={downloadName} href={src}>
                下載 PNG
              </a>
            </Button>
          )}
          <DialogClose asChild>
            <Button variant='outline'>關閉</Button>
          </DialogClose>
        </div>
        <div className='flex min-h-0 flex-1 gap-4'>
          {comparison && comparing && <LargePicture {...comparison} caption />}
          <LargePicture
            caption={comparison !== undefined && comparing}
            name={name}
            src={src}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PictureButton;
