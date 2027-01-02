import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface StepperProps extends ComponentProps<'nav'> {
  'aria-label': string;
}

const Stepper = ({ children, className, ...props }: StepperProps) => {
  return (
    <nav className={cn('w-full', className)} data-slot='stepper' {...props}>
      <ol className='flex flex-wrap items-center gap-1 [counter-reset:step]'>
        {children}
      </ol>
    </nav>
  );
};

export default Stepper;
