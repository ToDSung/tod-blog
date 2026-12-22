import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { MotionToastProps } from '@tod-workspace/ui/motion/MotionToast';

import MotionToast, {
  MotionToastDescription,
  MotionToastProvider,
  MotionToastTitle,
} from '@tod-workspace/ui/motion/MotionToast';

const Harness = (props: Partial<MotionToastProps>) => {
  const [open, setOpen] = useState(false);

  return (
    <MotionToastProvider>
      <button type='button' onClick={() => setOpen(true)}>
        Publish
      </button>
      <MotionToast open={open} onOpenChange={setOpen} {...props}>
        <MotionToastTitle className='title-class'>
          Post published
        </MotionToastTitle>
        <MotionToastDescription className='description-class'>
          It is now visible to every reader.
        </MotionToastDescription>
      </MotionToast>
    </MotionToastProvider>
  );
};

const toast = () =>
  document.querySelector<HTMLElement>('[data-slot="motion-toast"]');

const showToast = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
  await waitFor(() => expect(toast()).toBeInTheDocument());
  return toast() as HTMLElement;
};

describe('MotionToast', () => {
  it('stays unmounted while closed, then rises and fades in as the open toast', async () => {
    render(<Harness />);

    expect(toast()).not.toBeInTheDocument();

    // userEvent would let the first frames play before the start values are read.
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const item = toast() as HTMLElement;

    expect(item).toHaveAttribute('data-state', 'open');
    expect(item.style.opacity).toBe('0');
    expect(item.style.transform).toBe('translateY(16px) scale(0.95)');
    await waitFor(() => expect(item.style.opacity).toBe('1'));
  });

  it('keeps the toast mounted while it animates out, then removes it', async () => {
    render(<Harness />);
    const item = await showToast();

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(item).toBeInTheDocument();

    await waitFor(() => expect(item).not.toBeInTheDocument());
  });

  it('starts over in place when reopened while a swiped toast animates out', async () => {
    render(<Harness />);
    const swiped = await showToast();

    fireEvent.pointerDown(swiped, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(swiped, { clientX: 60, clientY: 0 });
    fireEvent.pointerMove(swiped, { clientX: 120, clientY: 0 });
    fireEvent.pointerUp(swiped, { clientX: 120, clientY: 0 });
    expect(swiped).toHaveAttribute('data-swipe', 'end');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="motion-toast"][data-swipe]')
      ).toBeNull()
    );
    expect(toast()).toBeInTheDocument();
  });

  it('reports a close once, even when Escape is pressed again during the exit', async () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<Harness open onOpenChange={onOpenChange} />);
    await waitFor(() => expect(toast()).toBeInTheDocument());

    fireEvent.keyDown(document.body, { key: 'Escape' });
    rerender(<Harness open={false} onOpenChange={onOpenChange} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it('closes itself after the duration set on the provider', async () => {
    const onOpenChange = vi.fn();
    render(
      <MotionToastProvider duration={50}>
        <MotionToast open onOpenChange={onOpenChange}>
          <MotionToastTitle>Post published</MotionToastTitle>
        </MotionToast>
      </MotionToastProvider>
    );

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('animates with motion alone, not with the CSS animation classes', async () => {
    render(<Harness />);

    expect((await showToast()).className).not.toMatch(/animate-(in|out)/);
  });

  it('is a popover-coloured panel with the shared outline, pinned to the bottom-right above modals', async () => {
    render(<Harness className='toast-class' />);

    expect(await showToast()).toHaveClass(
      'toast-class',
      'gap-1',
      'rounded-lg',
      'bg-popover',
      'p-4',
      'text-sm',
      'shadow-lg',
      'ring-1',
      'ring-foreground/10',
      'focus-visible:ring-2',
      'focus-visible:ring-ring/50',
      'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x)',
      'data-[swipe=cancel]:translate-x-0',
      'data-[swipe=cancel]:transition-[translate]',
      'data-[swipe=end]:translate-x-(--radix-toast-swipe-end-x)'
    );
    expect(
      document.querySelector('[data-slot="motion-toast-viewport"]')
    ).toHaveClass(
      'fixed',
      'right-4',
      'bottom-4',
      'z-100',
      'w-89',
      'focus-visible:ring-2',
      'focus-visible:ring-ring/50'
    );
  });

  it('renders one small ghost close button in the top-right corner', async () => {
    render(<Harness />);
    await showToast();
    const close = screen.getByRole('button', { name: 'Close' });

    expect(close).toHaveAttribute('data-slot', 'motion-toast-close');
    expect(close).toHaveAttribute('data-variant', 'ghost');
    expect(close).toHaveAttribute('data-size', 'sm');
    expect(close).toHaveClass('absolute', 'top-2', 'right-2');
    expect(close.parentElement?.closest('button')).toBeNull();
  });

  it('forwards a caller-supplied className alongside the base classes', async () => {
    render(<Harness />);
    await showToast();

    expect(screen.getByText('Post published')).toHaveClass(
      'title-class',
      'font-medium'
    );
    expect(screen.getByText('It is now visible to every reader.')).toHaveClass(
      'description-class',
      'text-muted-foreground'
    );
  });
});
