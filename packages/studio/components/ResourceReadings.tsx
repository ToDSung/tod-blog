import { cn } from 'cn';

import type { Resources } from '@/api/types';

import { formatGib } from '@/lib/batch';
import { isLow } from '@/lib/resources';

export interface ResourceReadingsProps {
  resources: Resources;
}

const show = (value: number | null, format: (value: number) => string) =>
  value === null ? '—' : format(value);

const ResourceReadings = ({ resources }: ResourceReadingsProps) => {
  const { commit, gpu, ram, vram } = resources;
  const readings = [
    {
      label: '可用 RAM',
      value: show(ram.availableMib, formatGib),
      low: isLow(ram),
    },
    {
      label: '可用 commit',
      value: show(commit.availableMib, formatGib),
      low: isLow(commit),
    },
    {
      label: '可用 VRAM',
      value: show(vram.availableMib, formatGib),
      low: false,
    },
    {
      label: 'GPU',
      value: show(gpu.usagePercent, value => `${value}%`),
      low: false,
    },
    {
      label: 'GPU 溫度',
      value: show(gpu.temperatureC, value => `${value}°C`),
      low: false,
    },
  ];

  return (
    <dl
      aria-label='資源'
      className='flex items-center gap-x-3 text-[0.8rem] whitespace-nowrap max-xl:w-80 max-xl:shrink-0 max-xl:flex-wrap max-xl:justify-end'
    >
      {readings.map(({ label, low, value }) => (
        <div
          key={label}
          className={cn(
            'flex gap-1',
            low ? 'text-warning' : 'text-muted-foreground'
          )}
        >
          <dt>{label}</dt>
          <dd
            className={cn(
              'font-medium tabular-nums',
              !low && 'text-foreground'
            )}
          >
            {value}
            {low && <span className='sr-only'>，低於警戒值</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
};

export default ResourceReadings;
