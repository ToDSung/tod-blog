import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import FadeIn from '@tod-workspace/ui/motion/FadeIn';

const fadeIn = () =>
  document.querySelector<HTMLElement>('[data-slot="fade-in"]')!;

const opacity = () => Number(fadeIn().style.opacity);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FadeIn', () => {
  it('starts hidden and shifted down, then eases into place once in view', async () => {
    render(<FadeIn>Latest posts</FadeIn>);

    expect(fadeIn()).toHaveTextContent('Latest posts');
    expect(fadeIn().style.opacity).toBe('0');
    expect(fadeIn().style.transform).toBe('translateY(16px)');

    await new Promise(resolve => setTimeout(resolve, 150));
    expect(opacity()).toBeGreaterThan(0);
    expect(opacity()).toBeLessThan(1);

    await waitFor(() => expect(opacity()).toBe(1));
    expect(fadeIn().style.transform).toBe('none');
  });

  it('stays visible after it leaves the viewport again', async () => {
    const observe = vi.spyOn(IntersectionObserver.prototype, 'observe');
    render(<FadeIn>Latest posts</FadeIn>);
    await waitFor(() => expect(opacity()).toBe(1));
    const observer = observe.mock.contexts[0] as IntersectionObserver & {
      callback: IntersectionObserverCallback;
    };

    act(() => {
      observer.callback(
        [
          { isIntersecting: false, target: fadeIn() },
        ] as unknown as IntersectionObserverEntry[],
        observer
      );
    });
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(opacity()).toBe(1);
  });

  it('lets a caller-supplied motion prop override the default', () => {
    render(<FadeIn initial={false}>Latest posts</FadeIn>);

    expect(fadeIn().style.opacity).not.toBe('0');
  });
});
