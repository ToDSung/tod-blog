import Card from '@tod-workspace/ui/components/Card';
import { cn } from 'cn';

import type { ReactNode } from 'react';

export interface PaneProps {
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
  header?: ReactNode;
  label: string;
}

const Pane = ({ children, className, footer, header, label }: PaneProps) => {
  return (
    <Card
      aria-label={label}
      className={cn('min-h-0 min-w-0 gap-0 py-0', className)}
      role='region'
    >
      {header && (
        <div className='flex shrink-0 items-center gap-2.5 px-4.5 pt-4'>
          {header}
        </div>
      )}
      <div className='flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4.5'>
        {children}
      </div>
      {footer && (
        <div className='flex shrink-0 flex-wrap items-center gap-2.5 px-4.5 pt-2.5 pb-4'>
          {footer}
        </div>
      )}
    </Card>
  );
};

export default Pane;
