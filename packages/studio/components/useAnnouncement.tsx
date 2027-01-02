import { useState } from 'react';

/** A status for screen readers. Its place in the page must not go away. */
export const useAnnouncement = () => {
  const [{ count, text }, setMessage] = useState({ count: 0, text: '' });

  const announce = (next: string) =>
    setMessage(previous => ({ count: previous.count + 1, text: next }));

  return {
    announce,
    announceMove: (place: number) => announce(`已移到第 ${place} 項`),
    // The same text twice is only read again when its element is new.
    region: (
      <p className='sr-only' role='status'>
        <span key={count}>{text}</span>
      </p>
    ),
  };
};
