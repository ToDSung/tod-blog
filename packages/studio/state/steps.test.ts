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
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
  {
    status: { kind: 'queued', work: 'images' },
    promptMode: 'direct',
    home: 'images',
    open: ['settings', 'images'],
  },
  {
    status: { kind: 'generating', samplingStep: 0, stage: 'first' },
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
  {
    status: { kind: 'generating', samplingStep: 0, stage: 'first' },
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
  {
    status: { kind: 'paused', since, work: 'prompts', regeneratingId: null },
    home: 'confirm',
    open: ['settings', 'confirm'],
  },
  {
    status: { kind: 'paused', since, work: 'images' },
    home: 'images',
    open: ['settings', 'confirm', 'images'],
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
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
  {
    status: { kind: 'done' },
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
  {
    status: { kind: 'done' },
    promptMode: 'direct',
    home: 'images',
    open: ['settings', 'images'],
  },
  {
    status: { kind: 'cancelled' },
    home: 'images',
    open: ['settings', 'confirm', 'images'],
  },
];

const view = (
  status: BatchStatus,
  { promptMode = 'generate' }: Partial<StepView> = {}
): StepView => ({ promptMode, status });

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
  const generating = view({
    kind: 'generating',
    samplingStep: 1,
    stage: 'first',
  });
  const done = view({ kind: 'done' });
  const direct = view({ kind: 'review' }, { promptMode: 'direct' });

  it.each<[string, Step, StepView, StepView, Step]>([
    ['watching the draft', 'settings', draft, prompting, 'confirm'],
    ['watching the review', 'confirm', review, queued, 'images'],
    ['watching the last image', 'images', generating, done, 'images'],
    ['settings that become locked', 'settings', review, queued, 'images'],
    ['settings that were locked', 'settings', queued, generating, 'settings'],
    ['settings that unlock', 'settings', prompting, review, 'settings'],
    ['reading the settings', 'settings', generating, done, 'settings'],
    ['reading the prompts', 'confirm', generating, done, 'confirm'],
    ['drawing again from the prompts', 'confirm', done, queued, 'images'],
    [
      'the base of a batch that draws again',
      'settings',
      done,
      queued,
      'settings',
    ],
    ['on a step that closes', 'confirm', review, direct, 'settings'],
    ['switching the prompt mode', 'settings', direct, review, 'settings'],
  ])('%s', (_, step, before, after, expected) => {
    expect(followStep(step, before, after)).toBe(expected);
  });
});
