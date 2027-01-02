import { expect, it } from 'vitest';

import type { Seed } from '@/api/types';
import type { BatchEdits } from '@/state/draftStore';
import type { MenuEdits } from '@/state/menuStore';

import { imageSettingsOf } from '@/lib/imageSettings';
import { UPSCALES } from '@/lib/stages';
import { isBatchEdits, isMenuEdits } from '@/state/storedEdits';
import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';

const { settings } = loadedSnapshot(createFakeClient()).batches[0];

const allSeeds = (seed: Seed): BatchEdits => ({
  settings: { dynamicSeed: seed, loraSeed: seed, samplingSeed: seed },
});

const asStored = (edits: unknown): unknown => JSON.parse(JSON.stringify(edits));

it.each<[string, BatchEdits]>([
  ['prompts', { prompts: [{ id: 'mine', settings: null, text: '' }] }],
  [
    'a prompt with its own settings',
    {
      prompts: [{ id: 'mine', settings: imageSettingsOf(settings), text: '' }],
    },
  ],
  ['every setting', { settings }],
  ['random seeds', allSeeds({ mode: 'random' })],
  ['fixed seeds', allSeeds({ mode: 'fixed', value: 0 })],
  [
    'a reference',
    { settings: { reference: { fileName: 'lake.png', id: 'lake' } } },
  ],
  ['no reference', { settings: { reference: null } }],
  ...UPSCALES.map((upscale): [string, BatchEdits] => [
    `a second stage with upscale ${upscale}`,
    { settings: { secondStage: { ...settings.secondStage, upscale } } },
  ]),
])('accepts the stored edit of a batch with %s', (_, edits) => {
  expect(isBatchEdits(asStored(edits))).toBe(true);
});

it('rejects prompts that were stored before they had settings', () => {
  expect(isBatchEdits({ prompts: [{ id: 'mine', text: '湖' }] })).toBe(false);
});

const draw = { count: 1, maxMultiplier: 1.2, minMultiplier: -0.5 };
const item = { enabled: false, id: 'mine', lora: 'river-stone', weight: 0 };

it.each<[string, MenuEdits]>([
  ['a draw from itself', { draw: { ...draw, scope: 'own' } }],
  ['a draw from all before', { draw: { ...draw, scope: 'ownAndPrevious' } }],
  ['items', { items: [item, { ...item, enabled: true, weight: -1.5 }] }],
  ['no items', { items: [] }],
  ['both', { draw: { ...draw, scope: 'own' }, items: [item] }],
])('accepts the stored edit of a menu with %s', (_, edits) => {
  expect(isMenuEdits(asStored(edits))).toBe(true);
});
