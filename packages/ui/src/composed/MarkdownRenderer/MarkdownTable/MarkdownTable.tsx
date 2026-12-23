import type { ComponentProps } from 'react';
import type { ExtraProps } from 'react-markdown';

export interface MarkdownTableProps
  extends ComponentProps<'table'>, ExtraProps {}

const MarkdownTable = ({ children }: MarkdownTableProps) => {
  return (
    <div
      className='typeset-scroll overflow-x-auto transition-[color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-ring/50'
      tabIndex={0}
    >
      <table className='w-max'>{children}</table>
    </div>
  );
};

export default MarkdownTable;
