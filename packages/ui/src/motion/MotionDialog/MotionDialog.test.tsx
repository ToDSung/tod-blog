import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MotionDialogProps } from '@tod-workspace/ui/motion/MotionDialog';

import Button from '@tod-workspace/ui/components/Button';
import {
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import MotionDialog, {
  MotionDialogContent,
} from '@tod-workspace/ui/motion/MotionDialog';

const renderDialog = (props: MotionDialogProps = {}) =>
  render(
    <MotionDialog {...props}>
      <DialogTrigger asChild>
        <Button>Edit profile</Button>
      </DialogTrigger>
      <MotionDialogContent className='content-class' lang='en'>
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>Change your display name.</DialogDescription>
        </DialogHeader>
      </MotionDialogContent>
    </MotionDialog>
  );

const overlay = () =>
  document.querySelector<HTMLElement>('[data-slot="motion-dialog-overlay"]')!;

const openDialog = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
  return screen.findByRole('dialog');
};

const settle = (dialog: HTMLElement) =>
  waitFor(() => {
    expect(dialog.style.opacity).toBe('1');
    expect(overlay().style.opacity).toBe('1');
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MotionDialog', () => {
  it('stays unmounted until the trigger is clicked, then fades the content and overlay in', async () => {
    renderDialog();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Synchronous click: the start values are gone after the first animation frame.
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
    const dialog = screen.getByRole('dialog');

    expect(dialog.style.opacity).toBe('0');
    expect(dialog.style.transform).toBe('translateY(8px) scale(0.95)');
    expect(overlay().style.opacity).toBe('0');
    expect(dialog).toHaveTextContent('Change your display name.');
    await settle(dialog);
  });

  it('starts open with defaultOpen', () => {
    renderDialog({ defaultOpen: true });

    expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
  });

  it('fades the content and overlay out while they stay mounted, then removes them', async () => {
    renderDialog();
    const dialog = await openDialog();
    const backdrop = overlay();
    await settle(dialog);

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('data-state', 'closed');
    expect(backdrop).toBeInTheDocument();

    await waitFor(() => {
      expect(Number(dialog.style.opacity)).toBeLessThan(1);
      expect(Number(backdrop.style.opacity)).toBeLessThan(1);
    });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(backdrop).not.toBeInTheDocument();
  });

  it('animates with motion alone, not with the CSS animation classes', async () => {
    renderDialog();

    const dialog = await openDialog();

    expect(dialog.className).not.toMatch(/animate-(in|out)/);
    expect(overlay().className).not.toMatch(/animate-(in|out)/);
  });

  it('follows a controlled open prop and reports the requested state', async () => {
    const onOpenChange = vi.fn();
    renderDialog({ open: true, onOpenChange });

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'open');
  });

  it('uses the overlay, shadow and close button shared with Dialog, and forwards props to the content', async () => {
    renderDialog();
    const dialog = await openDialog();

    expect(dialog).toHaveClass(
      'content-class',
      'shadow-lg',
      'ring-1',
      'ring-foreground/10'
    );
    expect(dialog).toHaveAttribute('lang', 'en');
    expect(overlay()).toHaveClass('bg-black/50');
    expect(overlay()).toHaveAttribute('data-state', 'open');

    const close = screen.getByRole('button', { name: 'Close' });

    expect(close).toHaveAttribute('data-slot', 'dialog-close');
    expect(close).toHaveAttribute('data-variant', 'ghost');
    expect(close).toHaveAttribute('data-size', 'sm');
  });

  it('refuses to render the content outside MotionDialog', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<MotionDialogContent />)).toThrow(
      'useMotionDialog must be used within <MotionDialog>'
    );
  });
});
