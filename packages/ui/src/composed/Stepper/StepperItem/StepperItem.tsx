import { cn } from 'cn';

import type { ComponentProps } from 'react';

export interface StepperItemProps extends ComponentProps<'button'> {
  current?: boolean;
}

const StepperItem = ({
  children,
  className,
  current = false,
  ...props
}: StepperItemProps) => {
  return (
    <li className='[counter-increment:step]'>
      <button
        aria-current={current ? 'step' : undefined}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-lg border border-transparent bg-clip-padding pr-2.5 pl-1.5 text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
          current
            ? 'bg-muted text-foreground'
            : 'text-muted-foreground hover:text-foreground',
          className
        )}
        data-slot='stepper-item'
        type='button'
        {...props}
      >
        <span
          // Chromium leaves a counter out of the button name unless it is also the alt text.
          className={cn(
            'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs tabular-nums before:content-[counter(step)] supports-[content:counter(step)/counter(step)]:before:content-[counter(step)/counter(step)]',
            current ? 'bg-primary text-primary-foreground' : 'bg-muted'
          )}
          data-slot='stepper-item-number'
        />
        {children}
      </button>
    </li>
  );
};

export default StepperItem;
