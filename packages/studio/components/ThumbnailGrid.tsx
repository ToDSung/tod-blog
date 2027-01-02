import IconButton from '@tod-workspace/ui/components/IconButton';
import { cn } from 'cn';
import { SearchIcon } from 'lucide-react';

import type { Ref } from 'react';

export type Thumbnail = {
  /** Width divided by height. */
  aspectRatio: number;
  id: string;
  label: string;
} & (
  | { kind: 'image'; src: string }
  | { kind: 'current' | 'incomplete' | 'pending' }
);

export interface ThumbnailGridProps {
  label: string;
  ref?: Ref<HTMLUListElement>;
  selectedId?: string;
  thumbnails: Thumbnail[];
  onOpen: (id: string) => void;
  onShowDetails: (id: string) => void;
}

// A 9rem wide thumbnail at 4:5. Every ratio gets a column of this area.
const AREA_REM = 101.25;

/** Between the narrowest and the widest picture, so that neither gets tiny or huge. */
const columnWidth = (thumbnails: Thumbnail[]) => {
  const ratios = thumbnails.map(({ aspectRatio }) => aspectRatio);
  const middle = Math.sqrt(Math.min(...ratios) * Math.max(...ratios));
  return Math.sqrt(AREA_REM * middle).toFixed(2);
};

const ThumbnailGrid = ({
  label,
  ref,
  selectedId,
  thumbnails,
  onOpen,
  onShowDetails,
}: ThumbnailGridProps) => {
  return (
    <ul
      ref={ref}
      aria-label={label}
      className='grid items-start gap-2.5'
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(min(${columnWidth(thumbnails)}rem, 100%), 1fr))`,
      }}
    >
      {thumbnails.map((thumbnail, index) => {
        const { aspectRatio, id, kind } = thumbnail;
        const frame = 'block w-full rounded-lg';

        if (kind === 'pending' || kind === 'current') {
          return (
            <li
              key={id}
              className={cn(
                frame,
                'grid place-items-center text-[0.8rem] tabular-nums',
                kind === 'current'
                  ? 'bg-accent text-foreground'
                  : 'bg-muted/60 text-muted-foreground'
              )}
              style={{ aspectRatio }}
            >
              {thumbnail.label}
            </li>
          );
        }

        return (
          <li key={id} className='relative scroll-m-4'>
            <button
              aria-label={thumbnail.label}
              aria-pressed={id === selectedId}
              className={cn(
                frame,
                kind === 'image' ? 'cursor-zoom-in' : 'cursor-pointer',
                'bg-muted outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                id === selectedId &&
                  'ring-2 ring-ring ring-offset-2 ring-offset-card'
              )}
              style={{ aspectRatio }}
              type='button'
              onClick={() =>
                kind === 'image' ? onOpen(id) : onShowDetails(id)
              }
            >
              {kind === 'image' ? (
                <img
                  alt=''
                  className='size-full rounded-lg object-contain'
                  src={thumbnail.src}
                />
              ) : (
                <span className='grid h-full place-items-center text-[0.8rem] text-warning'>
                  未完成
                </span>
              )}
            </button>
            <IconButton
              aria-label={`第 ${index + 1} 張的詳細資料`}
              className='absolute top-1.5 right-1.5 border-foreground/25'
              size='sm'
              variant='secondary'
              onClick={() => onShowDetails(id)}
            >
              <SearchIcon />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
};

export default ThumbnailGrid;
