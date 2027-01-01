import { useCallback, useEffect, useState } from 'react';

import type { BatchSettings, PromptPreview } from '@/api/types';

import { useStudio } from '@/state/StudioProvider';
import { useTask } from '@/steps/settings/prompts/useTask';

const CHECK_DELAY_MS = 300;

interface Answer {
  preview: PromptPreview;
  seedValue: number | null;
  userPrompt: string;
}

/** Expands the prompt after every edit, which is also how its syntax is checked. */
export const usePromptCheck = (
  { dynamicSeed, userPrompt }: BatchSettings,
  active: boolean
) => {
  const { client } = useStudio();
  const { cancel, error, run, running } = useTask();
  const [answer, setAnswer] = useState<Answer | null>(null);
  // Every snapshot may bring a new but equal seed object, which must not redraw.
  const seedValue = dynamicSeed.mode === 'fixed' ? dynamicSeed.value : null;

  const draw = useCallback(
    () =>
      void run(
        () =>
          client.previewPrompts({
            userPrompt,
            dynamicSeed:
              seedValue === null
                ? { mode: 'random' }
                : { mode: 'fixed', value: seedValue },
          }),
        preview => setAnswer({ preview, seedValue, userPrompt })
      ),
    [client, run, seedValue, userPrompt]
  );

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(draw, CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      cancel();
    };
  }, [active, cancel, draw]);

  const preview = active && answer ? answer.preview : null;
  const invalid = preview?.kind === 'invalid' ? preview : null;
  /** False while the answer belongs to an earlier text or seed. */
  const current =
    answer?.userPrompt === userPrompt &&
    (invalid !== null || answer.seedValue === seedValue);

  return {
    current,
    error,
    invalid,
    running,
    texts: preview?.kind === 'expanded' ? preview.texts : null,
    /** An edited text stays blocked until its own check ends. */
    blocksSubmit: invalid !== null && (current || error === null),
    draw,
  };
};

export type PromptCheck = ReturnType<typeof usePromptCheck>;
