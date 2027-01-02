'use client';

import IconButton from '@tod-workspace/ui/components/IconButton';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';

export interface MoveButtonsProps {
  disabled?: boolean;
  isFirst: boolean;
  isLast: boolean;
  /** Names the row in the labels of the buttons. */
  label: string;
  onMove: (offset: -1 | 1) => void;
}

const MoveButtons = ({
  disabled = false,
  isFirst,
  isLast,
  label,
  onMove,
}: MoveButtonsProps) => {
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);
  const movedRef = useRef<-1 | 1>(null);

  // Moving the row in the page and disabling the button both drop the focus.
  useEffect(() => {
    if (!movedRef.current) return;
    const buttons = [upRef.current, downRef.current];
    const active = document.activeElement;
    const focusIsElsewhere =
      active !== document.body && !buttons.some(button => button === active);
    if (movedRef.current === 1) buttons.reverse();
    const target = buttons.find(button => button?.disabled === false);
    if (!focusIsElsewhere) {
      if (!target) return;
      target.focus();
    }
    movedRef.current = null;
  });

  const move = (offset: -1 | 1) => {
    movedRef.current = offset;
    onMove(offset);
  };

  return (
    <>
      <IconButton
        ref={upRef}
        aria-label={`把${label}往前移`}
        disabled={disabled || isFirst}
        size='sm'
        variant='ghost'
        onClick={() => move(-1)}
      >
        <ArrowUpIcon />
      </IconButton>
      <IconButton
        ref={downRef}
        aria-label={`把${label}往後移`}
        disabled={disabled || isLast}
        size='sm'
        variant='ghost'
        onClick={() => move(1)}
      >
        <ArrowDownIcon />
      </IconButton>
    </>
  );
};

export default MoveButtons;
