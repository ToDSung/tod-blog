import { cn } from 'cn';

import type { Resources } from '@/api/types';

import { formatGib } from '@/lib/batch';

export interface ResourceReadingsProps {
  resources: Resources;
}

const ResourceReadings = ({ resources }: ResourceReadingsProps) => {
  const { commit, gpu, ram, vram } = resources;
  const readings = [
    {
      label: '可用 RAM',
      value: formatGib(ram.availableMib),
      low: ram.availableMib < ram.warnBelowMib,
    },
    {
      label: '可用 commit',
      value: formatGib(commit.availableMib),
      low: commit.availableMib < commit.warnBelowMib,
    },
    { label: '可用 VRAM', value: formatGib(vram.availableMib), low: false },
    { label: 'GPU', value: `${gpu.usagePercent}%`, low: false },
    { label: 'GPU 溫度', value: `${gpu.temperatureC}°C`, low: false },
  ];

  return (
    <dl
      aria-label='資源'
      className='flex items-center gap-3 text-[0.8rem] whitespace-nowrap'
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
