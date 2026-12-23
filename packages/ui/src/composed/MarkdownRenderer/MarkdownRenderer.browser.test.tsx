import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { userEvent as pointer } from 'vitest/browser';

import Callout from '@tod-workspace/ui/composed/Callout';
import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';
import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';

const PROPERTIES = [
  'background-color',
  'border-radius',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'list-style-type',
  'margin',
  'padding',
  'text-decoration',
  'text-underline-offset',
];

const styles = (slot: string) =>
  [...document.querySelectorAll(`[data-slot="${slot}"] *`)].map(element =>
    PROPERTIES.map(property =>
      getComputedStyle(element).getPropertyValue(property)
    )
  );

const textRect = (element: HTMLElement) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
};

describe('MarkdownRenderer', () => {
  it('keeps the prose styles out of CodeBlock', () => {
    const { unmount } = render(<CodeBlock code='a' language='none' />);
    const alone = styles('code-block');
    expect(alone).not.toHaveLength(0);
    unmount();
    render(<MarkdownRenderer>{'```none\na\n```'}</MarkdownRenderer>);

    expect(styles('code-block')).toEqual(alone);
  });

  it('keeps the prose styles out of Callout', () => {
    const { unmount } = render(
      <Callout title='Note'>
        {'\n'}
        <p>
          <a href='/a'>a</a> <code>b</code>
        </p>
        {'\n'}
        <ul>
          <li>c</li>
        </ul>
        {'\n'}
      </Callout>
    );
    const alone = styles('callout');
    expect(alone).not.toHaveLength(0);
    unmount();
    render(
      <MarkdownRenderer>
        {'> [!NOTE]\n> [a](/a) `b`\n>\n> - c'}
      </MarkdownRenderer>
    );

    expect(styles('callout')).toEqual(alone);
  });

  it('scrolls a wide table instead of widening the page', () => {
    const { container } = render(
      <MarkdownRenderer style={{ width: 300 }}>
        {`| ${'很寬的表格欄位 | '.repeat(9)}\n|${' --- |'.repeat(9)}`}
      </MarkdownRenderer>
    );

    expect(screen.getByRole('table').offsetWidth).toBeGreaterThan(300);
    expect(container.firstElementChild!.scrollWidth).toBe(300);
  });

  it('wraps a long sentence in a table cell', () => {
    render(
      <MarkdownRenderer style={{ width: 600 }}>
        {`| 套件 | 用途 |\n| --- | --- |\n| a | ${'很長的中文句子'.repeat(10)} |`}
      </MarkdownRenderer>
    );
    const [short, long] = screen.getAllByRole('cell').map(textRect);

    expect(long.height).toBeGreaterThan(short.height * 2);
    expect(screen.getByRole('table').offsetWidth).toBeLessThan(600);
  });

  it('keeps short table cells on one line when many columns scroll', () => {
    render(
      <MarkdownRenderer style={{ width: 300 }}>
        {`|${' a |'.repeat(9)}\n|${' --- |'.repeat(9)}\n| b |${' 簡短的儲存格內容 |'.repeat(8)}`}
      </MarkdownRenderer>
    );
    const [single, ...cells] = screen.getAllByRole('cell').map(textRect);

    for (const cell of cells) expect(cell.height).toBe(single.height);
  });

  it('reveals the heading anchor on keyboard focus', async () => {
    const user = userEvent.setup();
    render(<MarkdownRenderer>{'## 標題'}</MarkdownRenderer>);
    const anchor = within(screen.getByRole('heading')).getByRole('link');
    expect(getComputedStyle(anchor).opacity).toBe('0');

    await user.tab();

    expect(anchor).toHaveFocus();
    await waitFor(() => expect(getComputedStyle(anchor).opacity).toBe('1'));
  });

  it('reveals the heading anchor on hover', async () => {
    render(<MarkdownRenderer>{'## 標題'}</MarkdownRenderer>);
    const heading = screen.getByRole('heading');
    const anchor = within(heading).getByRole('link');
    expect(getComputedStyle(anchor).opacity).toBe('0');

    await pointer.hover(heading);

    await waitFor(() => expect(getComputedStyle(anchor).opacity).toBe('1'));
    await pointer.unhover(heading);
  });

  it.each([
    ['a loose list item', '- 文字\n\n  ```\n  a\n  ```'],
    ['a tight list item', '- 文字\n  ```\n  a\n  ```'],
    [
      'a tight list item in a callout',
      '> [!NOTE]\n> - 文字\n>   ```\n>   a\n>   ```',
    ],
    ['a blockquote', '> 文字\n>\n> ```\n> a\n> ```'],
  ])('separates a code block from the text above it in %s', (_, markdown) => {
    render(<MarkdownRenderer>{markdown}</MarkdownRenderer>);

    const text = screen.getByText('文字');
    const lineBottom =
      text.getBoundingClientRect().top +
      parseFloat(getComputedStyle(text).lineHeight);
    const block = document.querySelector('[data-slot="code-block"]')!;
    expect(block.getBoundingClientRect().top).toBeGreaterThan(lineBottom);
  });

  it('draws the link focus outline in the half-transparent ring colour', async () => {
    const user = userEvent.setup();
    render(
      <>
        <MarkdownRenderer>{'[a](/a)'}</MarkdownRenderer>
        <i className='text-ring/50' />
      </>
    );

    await user.tab();

    expect(getComputedStyle(screen.getByRole('link')).outlineColor).toBe(
      getComputedStyle(document.querySelector('i')!).color
    );
  });

  describe('inside a callout', () => {
    it('scrolls a wide table instead of widening the callout', () => {
      render(
        <MarkdownRenderer style={{ width: 300 }}>
          {`> [!NOTE]\n> | a |${' 很寬的表格欄位 |'.repeat(8)}\n> |${' --- |'.repeat(9)}`}
        </MarkdownRenderer>
      );
      const table = screen.getByRole('table');

      const [single, ...heads] = screen
        .getAllByRole('columnheader')
        .map(textRect);

      expect(table.offsetWidth).toBeGreaterThan(300);
      for (const head of heads) expect(head.height).toBe(single.height);
      expect(table.parentElement!.scrollWidth).toBe(table.offsetWidth);
      expect(screen.getByRole('note').scrollWidth).toBe(300);
    });

    it('separates the table cells', () => {
      render(
        <MarkdownRenderer>
          {'> [!NOTE]\n> | a | b |\n> | --- | --- |\n> | c | d |'}
        </MarkdownRenderer>
      );
      const [head] = screen.getAllByRole('columnheader');
      const [cell] = screen.getAllByRole('cell');

      expect(getComputedStyle(head).paddingRight).not.toBe('0px');
      expect(getComputedStyle(cell).paddingRight).not.toBe('0px');
      expect(getComputedStyle(cell).borderTopWidth).not.toBe('0px');
    });

    it('drops the bullets of a task list only', () => {
      render(
        <MarkdownRenderer>
          {'> [!NOTE]\n> - [x] a\n>\n> 文字\n>\n> - b'}
        </MarkdownRenderer>
      );

      expect(
        screen
          .getAllByRole('list')
          .map(list => getComputedStyle(list).listStyleType)
      ).toEqual(['none', 'disc']);
    });
  });
});
