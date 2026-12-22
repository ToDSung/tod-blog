'use client';

import { createContext, use } from 'react';

export const StaggerContext = createContext(false);

export const useStagger = (): boolean => use(StaggerContext);
