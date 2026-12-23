import type { CalloutProps } from '@tod-workspace/ui/composed/Callout';
import type { ComponentProps } from 'react';
import type { ExtraProps } from 'react-markdown';

import Callout from '@tod-workspace/ui/composed/Callout';

const ALERTS = new Map<string, Pick<CalloutProps, 'title' | 'variant'>>([
  ['note', { title: 'Note', variant: 'info' }],
  ['tip', { title: 'Tip', variant: 'tip' }],
  ['important', { title: 'Important', variant: 'info' }],
  ['warning', { title: 'Warning', variant: 'warning' }],
  ['caution', { title: 'Caution', variant: 'danger' }],
]);

export interface MarkdownBlockquoteProps
  extends ComponentProps<'blockquote'>, ExtraProps {}

const MarkdownBlockquote = ({ node, ...props }: MarkdownBlockquoteProps) => {
  const alert = ALERTS.get(String(node?.properties['dataAlert']));

  return alert ? (
    <Callout {...alert}>{props.children}</Callout>
  ) : (
    <blockquote {...props} />
  );
};

export default MarkdownBlockquote;
