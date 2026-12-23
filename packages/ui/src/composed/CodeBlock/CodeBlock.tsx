'use client';

import { cn } from 'cn';
import { Suspense } from 'react';

import type { ComponentProps } from 'react';

import HighlightedCode from '@tod-workspace/ui/composed/CodeBlock/HighlightedCode';
import CopyButton from '@tod-workspace/ui/composed/CopyButton';

export interface CodeBlockProps extends Omit<
  ComponentProps<'div'>,
  'children'
> {
  code: string;
  language?: string;
}

const CodeBlock = ({ className, code, language, ...props }: CodeBlockProps) => {
  return (
    <div
      className={cn(
        'rounded-lg bg-card text-sm text-card-foreground ring-1 ring-foreground/10',
        className
      )}
      data-slot='code-block'
      {...props}
    >
      <div
        className='flex items-center py-1 pr-1 pl-4'
        data-slot='code-block-header'
      >
        {language && (
          <span
            className='font-mono text-xs text-muted-foreground'
            data-slot='code-block-language'
          >
            {language}
          </span>
        )}
        <CopyButton
          aria-label='Copy code'
          className='ml-auto'
          size='sm'
          value={code}
        />
      </div>
      <pre
        className='overflow-x-auto rounded-b-lg px-4 pt-1 pb-4 transition-[color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
        data-slot='code-block-content'
        tabIndex={0}
      >
        <code>
          <Suspense fallback={code}>
            <HighlightedCode code={code} language={language} />
          </Suspense>
        </code>
      </pre>
    </div>
  );
};

export default CodeBlock;
