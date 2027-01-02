import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@tod-workspace/ui/components/Dialog';
import IconButton from '@tod-workspace/ui/components/IconButton';
import Switch from '@tod-workspace/ui/components/Switch';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useId, useState } from 'react';

import type { ReactNode } from 'react';

interface LargePictureProps {
  caption: boolean;
  name: string;
  src: string;
}

const LargePicture = ({ caption, name, src }: LargePictureProps) => {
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

export interface LargeViewProps {
  /** What the user can do with the picture. */
  actions: ReactNode;
  hasNext: boolean;
  hasPrevious: boolean;
  open: boolean;
  /** Counts from 1, as the label of the thumbnail does. */
  place: number;
  referenceSrc?: string;
  src: string;
  title: string;
  onClose: () => void;
  onMove: (offset: -1 | 1) => void;
  onReturnFocus: () => void;
}

/** The selected picture, as large as the window allows. */
const LargeView = ({
  actions,
  hasNext,
  hasPrevious,
  open,
  place,
  referenceSrc,
  src,
  title,
  onClose,
  onMove,
  onReturnFocus,
}: LargeViewProps) => {
  const [comparing, setComparing] = useState(false);
  const switchId = useId();
  const comparison = comparing ? referenceSrc : undefined;

  return (
    <Dialog open={open} onOpenChange={next => !next && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className='flex h-[calc(100dvh-2rem)] flex-col gap-3 sm:max-w-[calc(100%-2rem)]'
        showCloseButton={false}
        onCloseAutoFocus={event => {
          event.preventDefault();
          onReturnFocus();
        }}
        onOpenAutoFocus={event => {
          // A button with the focus would take the next Enter or Space.
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) {
            event.currentTarget.focus();
          }
        }}
      >
        <div className='flex min-h-0 flex-1 gap-4'>
          {comparison && (
            <LargePicture caption name='參考圖' src={comparison} />
          )}
          <LargePicture
            caption={comparison !== undefined}
            name={`第 ${place} 張圖片`}
            src={src}
          />
        </div>
        <div className='flex shrink-0 flex-wrap items-center gap-2.5'>
          <IconButton
            aria-disabled={!hasPrevious}
            aria-label='上一張'
            className='aria-disabled:opacity-50'
            size='lg'
            variant='outline'
            onClick={() => onMove(-1)}
          >
            <ChevronLeftIcon />
          </IconButton>
          <DialogTitle aria-live='polite' className='tabular-nums'>
            {title}
          </DialogTitle>
          <IconButton
            aria-disabled={!hasNext}
            aria-label='下一張'
            className='aria-disabled:opacity-50'
            size='lg'
            variant='outline'
            onClick={() => onMove(1)}
          >
            <ChevronRightIcon />
          </IconButton>
          {referenceSrc && (
            <div className='mx-2 flex shrink-0 items-center gap-2'>
              <Switch
                checked={comparing}
                id={switchId}
                onCheckedChange={setComparing}
              />
              <label className='text-[0.8rem] font-medium' htmlFor={switchId}>
                和參考圖並排
              </label>
            </div>
          )}
          {actions}
          <DialogClose asChild>
            <Button size='lg' variant='outline'>
              關閉
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default LargeView;
