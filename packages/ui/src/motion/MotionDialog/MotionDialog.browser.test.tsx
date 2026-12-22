import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  DialogDescription,
  DialogTitle,
} from '@tod-workspace/ui/components/Dialog';
import MotionDialog, {
  MotionDialogContent,
} from '@tod-workspace/ui/motion/MotionDialog';

describe('MotionDialog', () => {
  it('centers the content in the viewport once the enter animation settles', async () => {
    render(
      <MotionDialog defaultOpen>
        <MotionDialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Description</DialogDescription>
        </MotionDialogContent>
      </MotionDialog>
    );
    const dialog = await screen.findByRole('dialog');

    await waitFor(() => expect(dialog.style.transform).toBe('none'));
    const rect = dialog.getBoundingClientRect();

    expect(rect.left + rect.width / 2).toBeCloseTo(innerWidth / 2, 0);
    expect(rect.top + rect.height / 2).toBeCloseTo(innerHeight / 2, 0);
  });
});
