'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

interface ChapterKeysProps {
  previousPath?: string;
  nextPath?: string;
}

const OVERLAYS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const usesArrowKeys = (element: HTMLElement) =>
  element.isContentEditable ||
  element.matches('input, textarea, select') ||
  (element.scrollWidth > element.clientWidth &&
    ['auto', 'scroll'].includes(getComputedStyle(element).overflowX));

const ChapterKeys = ({ previousPath, nextPath }: ChapterKeysProps) => {
  const router = useRouter();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const path = { ArrowLeft: previousPath, ArrowRight: nextPath }[event.key];
      if (!path || event.defaultPrevented || event.repeat || event.isComposing)
        return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
        return;
      // Focus can be outside an open overlay, so its presence is what counts.
      if (document.querySelector(OVERLAYS)) return;

      let element = document.activeElement;
      while (element instanceof HTMLElement) {
        if (usesArrowKeys(element)) return;
        element = element.parentElement;
      }
      router.push(path);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [router, previousPath, nextPath]);

  return null;
};

export default ChapterKeys;
