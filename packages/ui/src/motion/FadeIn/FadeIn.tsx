'use client';

import { motion } from 'motion/react';

import type { HTMLMotionProps } from 'motion/react';

import { useStagger } from '@tod-workspace/ui/motion/Stagger';

export interface FadeInProps extends HTMLMotionProps<'div'> {}

const FadeIn = (props: FadeInProps) => {
  const staggered = useStagger();

  return (
    <motion.div
      data-slot='fade-in'
      transition={{ duration: 0.4, ease: 'easeOut' }}
      variants={{
        hidden: { opacity: 0, y: 16 },
        visible: { opacity: 1, y: 0 },
      }}
      // Inside a Stagger the parent's variant labels drive this element.
      {...(!staggered && {
        initial: 'hidden',
        viewport: { once: true },
        whileInView: 'visible',
      })}
      {...props}
    />
  );
};

export default FadeIn;
