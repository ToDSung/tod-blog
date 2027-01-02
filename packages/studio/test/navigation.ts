import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

// Next patches the history methods in the same way, to rerender its hooks.
for (const method of ['pushState', 'replaceState'] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args) => {
    original(...args);
    listeners.forEach(listener => listener());
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSearchParams = () =>
  new URLSearchParams(
    useSyncExternalStore(subscribe, () => window.location.search)
  );

export const usePathname = () =>
  useSyncExternalStore(subscribe, () => window.location.pathname);
