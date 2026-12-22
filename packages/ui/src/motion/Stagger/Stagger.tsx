'use client';

import { motion, stagger } from 'motion/react';

import type { HTMLMotionProps } from 'motion/react';

import { StaggerContext } from './useStagger';

export interface StaggerProps extends HTMLMotionProps<'div'> {}

const Stagger = (props: StaggerProps) => {
  return (
    <StaggerContext value>
      <motion.div
        data-slot='stagger'
        initial='hidden'
        transition={{ delayChildren: stagger(0.08) }}
        viewport={{ once: true }}
        whileInView='visible'
        {...props}
      />
    </StaggerContext>
  );
};

export default Stagger;
