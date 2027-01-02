'use client';

import Button from '@tod-workspace/ui/components/Button';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import ConnectionNotice from '@/components/ConnectionNotice';
import EngineControls from '@/components/EngineControls';
import OutputSheet from '@/components/OutputSheet';
import ResourceReadings from '@/components/ResourceReadings';
import ResourceWarning from '@/components/ResourceWarning';
import { useSnapshot } from '@/state/StudioProvider';
import {
  batchHref,
  lorasHref,
  useRequestedView,
  useSelectedBatch,
} from '@/state/useSelectedBatch';

const TopBar = () => {
  const { connection, resources } = useSnapshot();
  const batch = useSelectedBatch();
  const view = useRequestedView(batch);
  const onLoras = usePathname().startsWith('/loras');
  const screens = [
    {
      label: '批次',
      href: batchHref(batch?.id, view),
      current: !onLoras,
    },
    {
      label: 'LoRA 選單庫',
      href: lorasHref(batch?.id, view),
      current: onLoras,
    },
  ];

  return (
    <header className='shrink-0'>
      <div className='flex h-13 items-center gap-4 px-5'>
        <span className='text-base font-semibold'>Studio</span>
        <nav aria-label='畫面' className='flex gap-1'>
          {screens.map(({ current, href, label }) => (
            <Button
              key={label}
              asChild
              variant={current ? 'secondary' : 'ghost'}
            >
              <Link aria-current={current ? 'page' : undefined} href={href}>
                {label}
              </Link>
            </Button>
          ))}
        </nav>
        <div className='flex min-w-0 flex-1 items-center justify-end gap-4'>
          <EngineControls />
          <ResourceReadings resources={resources} />
          <OutputSheet />
        </div>
      </div>
      {connection === 'lost' && <ConnectionNotice />}
      <ResourceWarning />
    </header>
  );
};

export default TopBar;
