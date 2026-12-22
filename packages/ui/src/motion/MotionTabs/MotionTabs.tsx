'use client';

import { useId, useMemo, useState } from 'react';

import type { TabsProps } from '@tod-workspace/ui/components/Tabs';

import Tabs from '@tod-workspace/ui/components/Tabs';

import { MotionTabsContext } from './useMotionTabs';

export interface MotionTabsProps extends TabsProps {}

const MotionTabs = ({
  defaultValue,
  value,
  onValueChange,
  ...props
}: MotionTabsProps) => {
  const indicatorId = useId();
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const activeValue = value ?? uncontrolledValue;

  const contextValue = useMemo(
    () => ({ indicatorId, value: activeValue }),
    [activeValue, indicatorId]
  );

  const handleValueChange = (nextValue: string) => {
    setUncontrolledValue(nextValue);
    onValueChange?.(nextValue);
  };

  return (
    <MotionTabsContext value={contextValue}>
      <Tabs
        defaultValue={defaultValue}
        value={value}
        onValueChange={handleValueChange}
        {...props}
      />
    </MotionTabsContext>
  );
};

export default MotionTabs;
