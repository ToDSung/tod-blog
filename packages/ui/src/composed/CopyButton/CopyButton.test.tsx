import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CopyButton from '@tod-workspace/ui/composed/CopyButton';

const writeText = vi.fn<(text: string) => Promise<void>>();

const setClipboard = (clipboard: unknown) => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: clipboard,
  });
};

const button = (name = 'Copy') => screen.getByRole('button', { name });

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

const advance = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const icon = (element: HTMLElement) => element.querySelector('svg');

describe('CopyButton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockReset().mockResolvedValue(undefined);
    setClipboard({ writeText });
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('is a ghost copy button that does not submit forms', () => {
    render(<CopyButton value='text' />);

    expect(button()).toHaveAttribute('data-slot', 'copy-button');
    expect(button()).toHaveAttribute('data-variant', 'ghost');
    expect(button()).toHaveAttribute('type', 'button');
    expect(icon(button())).toHaveClass('lucide-copy');
  });

  it('takes a caller label and forwards other props', () => {
    render(<CopyButton aria-label='Copy code' disabled value='text' />);

    expect(button('Copy code')).toBeDisabled();
  });

  it('writes exactly the value to the clipboard', async () => {
    render(<CopyButton value={'  const a = 1;\n'} />);

    await click(button());

    expect(writeText).toHaveBeenCalledExactlyOnceWith('  const a = 1;\n');
  });

  it('shows the copied state for two seconds, then reverts', async () => {
    render(<CopyButton value='text' />);

    await click(button());

    expect(icon(button('Copied'))).toHaveClass('lucide-check');
    advance(1999);
    expect(button('Copied')).toBeInTheDocument();
    advance(1);
    expect(icon(button())).toHaveClass('lucide-copy');
  });

  it('restarts the two seconds on a second click', async () => {
    render(<CopyButton value='text' />);

    await click(button());
    advance(1500);
    await click(button('Copied'));
    advance(1999);

    expect(button('Copied')).toBeInTheDocument();
    advance(1);
    expect(button()).toBeInTheDocument();
  });

  it('clears the revert timer on unmount', async () => {
    const { unmount } = render(<CopyButton value='text' />);

    await click(button());
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('stays idle when the write is rejected', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<CopyButton value='text' />);

    await click(button());

    expect(icon(button())).toHaveClass('lucide-copy');
  });

  it('stays idle without a clipboard', async () => {
    setClipboard(undefined);
    render(<CopyButton value='text' />);

    await click(button());

    expect(icon(button())).toHaveClass('lucide-copy');
  });

  it('still calls a caller onClick', async () => {
    const onClick = vi.fn();
    render(<CopyButton value='text' onClick={onClick} />);

    await click(button());

    expect(onClick).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledOnce();
  });
});
