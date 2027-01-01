import { onTestFinished, vi } from 'vitest';

/**
 * Keeps the dialogs that open from now on mounted after they close, as their
 * exit animation does in a browser.
 */
export const holdExitAnimations = () => {
  const original = window.getComputedStyle.bind(window);
  const spy = vi
    .spyOn(window, 'getComputedStyle')
    .mockImplementation((element, pseudo) =>
      Object.defineProperty(original(element, pseudo), 'animationName', {
        get: () => element.getAttribute('data-state') ?? 'none',
      })
    );
  onTestFinished(() => spy.mockRestore());
};
