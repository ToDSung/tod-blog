import { toString } from 'hast-util-to-string';

import type { ComponentProps } from 'react';
import type { ExtraProps } from 'react-markdown';

import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';

export interface MarkdownPreProps extends ComponentProps<'pre'>, ExtraProps {}

const MarkdownPre = ({ node }: MarkdownPreProps) => {
  const code = node?.children[0];
  if (code?.type !== 'element') return null;

  // HackMD writes ```js= to number the lines; the rest is the language.
  const language = /language-([^\s=]+)/.exec(
    String(code.properties.className)
  )?.[1];

  return (
    <CodeBlock code={toString(code).replace(/\n$/, '')} language={language} />
  );
};

export default MarkdownPre;
