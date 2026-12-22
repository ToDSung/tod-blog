import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import FadeIn from '@tod-workspace/ui/motion/FadeIn';
import Stagger from '@tod-workspace/ui/motion/Stagger';

const stagger = () =>
  document.querySelector<HTMLElement>('[data-slot="stagger"]')!;

const opacity = (text: string) => Number(screen.getByText(text).style.opacity);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Stagger', () => {
  it('reveals its FadeIn children one after another', async () => {
    render(
      <Stagger>
        <FadeIn>First</FadeIn>
        <FadeIn>Second</FadeIn>
        <FadeIn>Third</FadeIn>
      </Stagger>
    );

    expect(stagger()).toHaveTextContent('FirstSecondThird');
    expect(opacity('First')).toBe(0);
    expect(opacity('Third')).toBe(0);

    await waitFor(() => expect(opacity('First')).toBeGreaterThan(0));
    expect(opacity('Third')).toBe(0);

    await waitFor(() => expect(opacity('Third')).toBe(1));
  });

  it('keeps its children visible after it leaves the viewport again', async () => {
    const observe = vi.spyOn(IntersectionObserver.prototype, 'observe');
    render(
      <Stagger>
        <FadeIn>First</FadeIn>
      </Stagger>
    );
    await waitFor(() => expect(opacity('First')).toBe(1));
    const observer = observe.mock.contexts[0] as IntersectionObserver & {
      callback: IntersectionObserverCallback;
    };

    act(() => {
      observer.callback(
        [
          { isIntersecting: false, target: stagger() },
        ] as unknown as IntersectionObserverEntry[],
        observer
      );
    });
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(opacity('First')).toBe(1);
  });

  it('lets a caller-supplied motion prop override the default', () => {
    render(
      <Stagger initial='visible'>
        <FadeIn>First</FadeIn>
      </Stagger>
    );

    expect(opacity('First')).toBe(1);
  });
});
