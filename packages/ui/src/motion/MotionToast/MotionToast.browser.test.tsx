import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import MotionToast, {
  MotionToastProvider,
  MotionToastTitle,
} from '@tod-workspace/ui/motion/MotionToast';

interface ToastDemoProps {
  name: string;
}

const ToastDemo = ({ name }: ToastDemoProps) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type='button' onClick={() => setOpen(true)}>
        Open {name}
      </button>
      <button type='button' onClick={() => setOpen(false)}>
        Dismiss {name}
      </button>
      <MotionToast open={open} onOpenChange={setOpen}>
        <MotionToastTitle>{name}</MotionToastTitle>
      </MotionToast>
    </>
  );
};

const button = (name: string) => screen.getByRole('button', { name });

const toasts = () => document.querySelectorAll('[data-slot="motion-toast"]');

const closeButton = (name: string) =>
  screen
    .getByText(name)
    .closest('li')!
    .querySelector<HTMLElement>('[data-slot="motion-toast-close"]')!;

const openToast = async (name: string) => {
  await userEvent.click(button(`Open ${name}`));
  await screen.findByText(name);
};

const waitForToasts = (count: number) =>
  waitFor(() => expect(toasts()).toHaveLength(count), { timeout: 3000 });

const waitForFocusInToast = (name: string) =>
  waitFor(() =>
    expect(screen.getByText(name).closest('li')).toContainElement(
      document.activeElement as HTMLElement
    )
  );

const exitingToast = () =>
  document.querySelector('[data-slot="motion-toast"][inert]');

const reopenDuringExit = async (name: string) => {
  await waitFor(() => expect(exitingToast()).toBeInTheDocument(), {
    timeout: 3000,
  });
  button(`Open ${name}`).click();
  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="motion-toast"]:not([inert])')
    ).toBeInTheDocument()
  );
};

const closers = {
  mouse: () => userEvent.click(closeButton('Saved')),
  keyboard: async () => {
    closeButton('Saved').focus();
    await userEvent.keyboard('{Enter}');
  },
  'mouse with nothing focused before': async () => {
    (document.activeElement as HTMLElement).blur();
    await userEvent.click(closeButton('Saved'));
  },
  'Escape while hovered': async () => {
    await userEvent.hover(closeButton('Saved'));
    await userEvent.keyboard('{Escape}');
  },
};

describe('MotionToast', () => {
  it.each(Object.entries(closers))(
    'still closes the next toast by itself after a close by %s',
    async (_, close) => {
      render(
        <MotionToastProvider duration={1000}>
          <ToastDemo name='Saved' />
        </MotionToastProvider>
      );
      await openToast('Saved');

      await close();
      await waitForToasts(0);
      await openToast('Saved');

      await waitForToasts(0);
    }
  );

  it('returns focus to where it was when the close button closes the last toast', async () => {
    render(
      <MotionToastProvider>
        <ToastDemo name='Saved' />
      </MotionToastProvider>
    );
    await openToast('Saved');
    await userEvent.keyboard('{F8}{Tab}{Tab}');
    expect(closeButton('Saved')).toHaveFocus();

    await userEvent.keyboard('{Enter}');

    await waitForToasts(0);
    expect(button('Open Saved')).toHaveFocus();
  });

  it('returns focus to where it was when the parent closes the last toast', async () => {
    render(
      <MotionToastProvider>
        <ToastDemo name='Saved' />
      </MotionToastProvider>
    );
    await openToast('Saved');
    await userEvent.keyboard('{F8}{Tab}');
    await waitForFocusInToast('Saved');

    button('Dismiss Saved').click();

    await waitForToasts(0);
    expect(button('Open Saved')).toHaveFocus();
  });

  it('closes by itself again when reopened while it was closing itself', async () => {
    render(
      <MotionToastProvider duration={1000}>
        <ToastDemo name='Saved' />
      </MotionToastProvider>
    );
    await openToast('Saved');

    await reopenDuringExit('Saved');

    await waitForToasts(0);
  });

  it('returns focus from a toast that was reopened during its exit', async () => {
    render(
      <MotionToastProvider>
        <ToastDemo name='Saved' />
      </MotionToastProvider>
    );
    await openToast('Saved');
    button('Dismiss Saved').click();
    await reopenDuringExit('Saved');
    await waitForToasts(1);

    closeButton('Saved').focus();
    await userEvent.keyboard('{Enter}');

    await waitForToasts(0);
    expect(button('Open Saved')).toHaveFocus();
  });

  it.each(['close button', 'parent'])(
    'keeps focus among the toasts when the %s closes one of several',
    async closer => {
      render(
        <MotionToastProvider>
          <ToastDemo name='Saved' />
          <ToastDemo name='Copied' />
        </MotionToastProvider>
      );
      await openToast('Saved');
      await openToast('Copied');
      closeButton('Copied').focus();

      if (closer === 'parent') button('Dismiss Copied').click();
      else await userEvent.keyboard('{Enter}');

      await waitForToasts(1);
      expect(screen.getByRole('region')).toContainElement(
        document.activeElement as HTMLElement
      );
      await userEvent.keyboard('{Tab}');
      await waitForFocusInToast('Saved');
    }
  );
});
