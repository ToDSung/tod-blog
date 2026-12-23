import { cn } from 'cn';
import {
  InfoIcon,
  LightbulbIcon,
  OctagonAlertIcon,
  TriangleAlertIcon,
} from 'lucide-react';

import type { AlertProps } from '@tod-workspace/ui/components/Alert';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import Alert, {
  AlertDescription,
  AlertTitle,
} from '@tod-workspace/ui/components/Alert';

export interface CalloutProps extends Omit<AlertProps, 'title' | 'variant'> {
  title: ReactNode;
  variant?: 'info' | 'tip' | 'warning' | 'danger';
}

const VARIANTS: Record<
  NonNullable<CalloutProps['variant']>,
  { className: string; Icon: LucideIcon }
> = {
  info: { className: 'bg-info/10 text-info', Icon: InfoIcon },
  tip: { className: 'bg-tip/10 text-tip', Icon: LightbulbIcon },
  warning: {
    className: 'bg-warning/10 text-warning',
    Icon: TriangleAlertIcon,
  },
  danger: {
    className: 'bg-destructive/10 text-destructive',
    Icon: OctagonAlertIcon,
  },
};

const Callout = ({
  children,
  className,
  title,
  variant = 'info',
  ...props
}: CalloutProps) => {
  const { className: variantClassName, Icon } = VARIANTS[variant];

  return (
    <Alert
      className={cn(variantClassName, className)}
      data-slot='callout'
      data-variant={variant}
      role='note'
      {...props}
    >
      <Icon aria-hidden='true' />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className='min-w-0 text-foreground *:not-last:mb-4 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li>[data-slot]]:mt-2 [&_ul.contains-task-list]:list-none [&_ul.contains-task-list]:pl-1 [&_td]:max-w-[20em] [&_td]:border-t [&_td]:align-top [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_code:not(pre_*)]:rounded-sm [&_code:not(pre_*)]:bg-foreground/10 [&_code:not(pre_*)]:px-[0.3em] [&_code:not(pre_*)]:py-[0.125em] [&_code:not(pre_*)]:text-[0.85em]'>
        {children}
      </AlertDescription>
    </Alert>
  );
};

export default Callout;
