import { cn } from 'cn';

export type Thumbnail =
  | { kind: 'image'; id: string; background: string; label: string }
  | { kind: 'incomplete'; id: string; label: string }
  | { kind: 'current'; id: string; label: string }
  | { kind: 'pending'; id: string; label: string };

export interface ThumbnailGridProps {
  /** Width divided by height. */
  aspectRatio: number;
  label: string;
  selectedId?: string;
  thumbnails: Thumbnail[];
  onSelect?: (id: string) => void;
}

// A 9rem wide thumbnail at 4:5. Every ratio gets a column of this area.
const AREA_REM = 101.25;

const ThumbnailGrid = ({
  aspectRatio,
  label,
  selectedId,
  thumbnails,
  onSelect,
}: ThumbnailGridProps) => {
  const columnRem = Math.sqrt(AREA_REM * aspectRatio).toFixed(2);

  return (
    <ul
      aria-label={label}
      className='grid gap-2.5'
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(min(${columnRem}rem, 100%), 1fr))`,
      }}
    >
      {thumbnails.map(thumbnail => {
        const { id, kind } = thumbnail;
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

        const style = {
          aspectRatio,
          backgroundImage: kind === 'image' ? thumbnail.background : undefined,
        };
        const content = kind === 'incomplete' && (
          <span className='grid h-full place-items-center text-[0.8rem] text-warning'>
            未完成
          </span>
        );

        return (
          <li key={id}>
            {onSelect ? (
              <button
                aria-label={thumbnail.label}
                aria-pressed={id === selectedId}
                className={cn(
                  frame,
                  'cursor-pointer bg-muted bg-contain bg-center bg-no-repeat outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-card',
                  id === selectedId &&
                    'ring-2 ring-ring ring-offset-2 ring-offset-card'
                )}
                style={style}
                type='button'
                onClick={() => onSelect(id)}
              >
                {content}
              </button>
            ) : (
              <div
                aria-label={thumbnail.label}
                className={cn(
                  frame,
                  'bg-muted bg-contain bg-center bg-no-repeat'
                )}
                role='img'
                style={style}
              >
                {content}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default ThumbnailGrid;
