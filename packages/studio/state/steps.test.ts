import { describe, expect, it } from 'vitest';

import type { BatchStatus } from '@/api/types';
import type { Step, StepView } from '@/state/steps';

import {
  STEPS,
  canOpenStep,
  followStep,
  homeStep,
  resolveStep,
} from '@/state/steps';

const since = '2026-12-31T00:00:00Z';
const reason = 'stopped';

interface Case {
  hasImages?: boolean;
  home: Step;
  open: Step[];
  promptMode?: StepView['promptMode'];
  status: BatchStatus;
}

const CASES: Case[] = [
  { status: { kind: 'draft' }, home: 'settings', open: ['settings'] },
  {
    status: { kind: 'prompting', regeneratingId: null },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'review' },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'review' },
    promptMode: 'direct',
    home: 'settings',
    open: ['settings'],
  },
  {
    status: { kind: 'queued', work: 'prompts', regeneratingId: null },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'queued', work: 'images' },
    home: 'generate',
    open: ['settings', 'confirm', 'generate'],
  },
  {
    status: { kind: 'queued', work: 'images' },
    promptMode: 'direct',
    home: 'generate',
    open: ['settings', 'generate'],
  },
  {
    status: { kind: 'generating', samplingStep: 0, stage: 'first' },
    home: 'generate',
    open: ['settings', 'confirm', 'generate'],
  },
  {
    status: { kind: 'generating', samplingStep: 0, stage: 'first' },
    hasImages: true,
    home: 'generate',
    open: ['settings', 'confirm', 'generate', 'result'],
  },
  {
    status: { kind: 'paused', since, work: 'prompts', regeneratingId: null },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'paused', since, work: 'images' },
    hasImages: true,
    home: 'generate',
    open: ['settings', 'confirm', 'generate', 'result'],
  },
  {
    status: {
      kind: 'interrupted',
      reason,
      work: 'prompts',
      regeneratingId: null,
    },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'interrupted', reason, work: 'images' },
    home: 'generate',
    open: ['settings', 'confirm', 'generate'],
  },
  {
    status: { kind: 'done' },
    hasImages: true,
    home: 'result',
    open: ['settings', 'confirm', 'generate', 'result'],
  },
  {
    status: { kind: 'done' },
    hasImages: true,
    promptMode: 'direct',
    home: 'result',
    open: ['settings', 'generate', 'result'],
  },
  {
    status: { kind: 'cancelled' },
    hasImages: true,
    home: 'result',
    open: ['settings', 'confirm', 'generate', 'result'],
  },
];

const view = (
  status: BatchStatus,
  { hasImages = false, promptMode = 'generate' }: Partial<StepView> = {}
): StepView => ({ hasImages, promptMode, status });

describe('steps of each batch status', () => {
  it.each(
    CASES.map(testCase => [JSON.stringify(testCase.status), testCase] as const)
  )('%s', (_, { home, open, status, ...options }) => {
    const batch = view(status, options);

    expect(homeStep(batch)).toBe(home);
    expect(STEPS.filter(step => canOpenStep(step, batch))).toEqual(open);
    for (const step of STEPS) {
      expect(resolveStep(step, batch)).toBe(open.includes(step) ? step : home);
    }
  });

  it('opens the home step when none is requested', () => {
    expect(resolveStep(undefined, view({ kind: 'review' }))).toBe('confirm');
  });
});

describe('followStep', () => {
  const draft = view({ kind: 'draft' });
  const prompting = view({ kind: 'prompting', regeneratingId: null });
  const review = view({ kind: 'review' });
  const queued = view({ kind: 'queued', work: 'images' });
  const generating = view(
    { kind: 'generating', samplingStep: 1, stage: 'first' },
    { hasImages: true }
  );
  const done = view({ kind: 'done' }, { hasImages: true });
  const direct = view({ kind: 'review' }, { promptMode: 'direct' });

  it.each<[string, Step, StepView, StepView, Step]>([
    ['watching the draft', 'settings', draft, prompting, 'confirm'],
    ['watching the review', 'confirm', review, queued, 'generate'],
    ['watching the last image', 'generate', generating, done, 'result'],
    ['settings that become locked', 'settings', review, queued, 'generate'],
    ['settings that were locked', 'settings', queued, generating, 'settings'],
    ['settings that unlock', 'settings', prompting, review, 'settings'],
    ['reading the settings', 'settings', generating, done, 'settings'],
    ['reading the prompts', 'confirm', generating, done, 'confirm'],
    ['on a step that closes', 'confirm', review, direct, 'settings'],
    ['switching the prompt mode', 'settings', direct, review, 'settings'],
  ])('%s', (_, step, before, after, expected) => {
    expect(followStep(step, before, after)).toBe(expected);
  });
});
