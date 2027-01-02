import Badge from '@tod-workspace/ui/components/Badge';

import type { BatchStatus } from '@/api/types';

import { STATUS_LABEL } from '@/lib/labels';

const TONE: Record<BatchStatus['kind'], string> = {
  draft: '',
  prompting: 'bg-info/15 text-info',
  review: 'bg-warning/15 text-warning',
  queued: '',
  generating: 'bg-info/15 text-info',
  paused: 'bg-warning/15 text-warning',
  interrupted: 'bg-destructive/10 text-destructive',
  done: 'bg-tip/15 text-tip',
  cancelled: '',
};

export interface StatusBadgeProps {
  status: BatchStatus;
}

const StatusBadge = ({ status }: StatusBadgeProps) => {
  return (
    <Badge className={TONE[status.kind]} variant='secondary'>
      {STATUS_LABEL[status.kind]}
    </Badge>
  );
};

export default StatusBadge;
