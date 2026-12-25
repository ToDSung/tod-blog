import Badge from '@tod-workspace/ui/components/Badge';
import Link from 'next/link';

import type { ComponentProps } from 'react';

interface TagLinkProps extends ComponentProps<typeof Link> {
  isCurrent?: boolean;
}

const TagLink = ({ isCurrent = false, ...props }: TagLinkProps) => (
  <Badge
    asChild
    className='h-7 px-3 text-sm font-normal'
    variant={isCurrent ? 'default' : 'outline'}
  >
    <Link aria-current={isCurrent ? 'page' : undefined} {...props} />
  </Badge>
);

export default TagLink;
