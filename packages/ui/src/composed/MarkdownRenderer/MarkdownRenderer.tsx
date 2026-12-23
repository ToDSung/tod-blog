import { cn } from 'cn';
import { toString } from 'hast-util-to-string';
import Markdown from 'react-markdown';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import rehypeSlug from 'rehype-slug';
import remarkGfm from 'remark-gfm';
import { visit } from 'unist-util-visit';

import type { Root } from 'mdast';
import type { ComponentProps } from 'react';
import type { Components, Options } from 'react-markdown';
import type { Options as AutolinkOptions } from 'rehype-autolink-headings';

import MarkdownBlockquote from '@tod-workspace/ui/composed/MarkdownRenderer/MarkdownBlockquote';
import MarkdownPre from '@tod-workspace/ui/composed/MarkdownRenderer/MarkdownPre';
import MarkdownTable from '@tod-workspace/ui/composed/MarkdownRenderer/MarkdownTable';

const ALERT_MARKER =
  /^\[!(note|tip|important|warning|caution)\][^\S\n]*(\n|$)/i;

const remarkAlerts = () => (tree: Root) => {
  visit(tree, 'blockquote', blockquote => {
    const [paragraph] = blockquote.children;
    if (paragraph?.type !== 'paragraph') return;

    const [text, next] = paragraph.children;
    if (text?.type !== 'text') return;

    const marker = ALERT_MARKER.exec(text.value);
    if (!marker) return;

    const endsLine = marker[2] === '\n' || !next || next.type === 'break';
    if (!endsLine) return;

    blockquote.data = {
      hProperties: { dataAlert: marker[1].toLowerCase() },
    };
    text.value = text.value.slice(marker[0].length);
    if (!text.value && next?.type === 'break') paragraph.children.splice(0, 2);
    if (!text.value && !next) blockquote.children.shift();
  });
};

const autolinkOptions: AutolinkOptions = {
  behavior: 'append',
  content: { type: 'text', value: '#' },
  headingProperties: { className: ['group/heading'] },
  properties: heading => ({
    ariaLabel: `Direct link to ${toString(heading)}`,
    className: [
      'ml-2 text-muted-foreground no-underline opacity-0 transition-opacity group-hover/heading:opacity-100 focus-visible:opacity-100',
    ],
  }),
  // The generated footnotes heading is visually hidden, and so would its link be.
  test: heading => heading.properties.id !== 'footnote-label',
};

const REMARK_PLUGINS: Options['remarkPlugins'] = [remarkGfm, remarkAlerts];

const REHYPE_PLUGINS: Options['rehypePlugins'] = [
  rehypeSlug,
  [rehypeAutolinkHeadings, autolinkOptions],
];

const COMPONENTS: Components = {
  blockquote: MarkdownBlockquote,
  pre: MarkdownPre,
  table: MarkdownTable,
};

export interface MarkdownRendererProps extends Omit<
  ComponentProps<'div'>,
  'children'
> {
  children: string;
}

const MarkdownRenderer = ({
  children,
  className,
  ...props
}: MarkdownRendererProps) => {
  return (
    <div
      className={cn('typeset', className)}
      data-slot='markdown-renderer'
      {...props}
    >
      <Markdown
        components={COMPONENTS}
        rehypePlugins={REHYPE_PLUGINS}
        remarkPlugins={REMARK_PLUGINS}
        skipHtml
      >
        {children}
      </Markdown>
    </div>
  );
};

export default MarkdownRenderer;
