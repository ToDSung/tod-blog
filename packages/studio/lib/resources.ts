import type { Resources } from '@/api/types';

/** A value that cannot be read is not low. */
export const isLow = <Memory extends Resources['ram']>(
  memory: Memory
): memory is Memory & { availableMib: number } =>
  memory.availableMib !== null && memory.availableMib < memory.warnBelowMib;
