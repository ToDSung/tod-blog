import { cn } from 'cn';
import { Loader2Icon } from 'lucide-react';

import type { ComponentProps } from 'react';

export interface SpinnerProps extends ComponentProps<'svg'> {}

const Spinner = ({ className, ...props }: SpinnerProps) => {
  return (
    <Loader2Icon
      aria-label='Loading'
      className={cn('size-4 animate-spin', className)}
      data-slot='spinner'
      role='status'
      {...props}
    />
  );
};

export default Spinner;
