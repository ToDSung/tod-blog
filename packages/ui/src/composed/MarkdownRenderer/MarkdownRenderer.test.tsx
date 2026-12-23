import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';

const DOCUMENT = `# 簡單閱讀

## 表格與清單

| 套件 | 用途 |
| --- | --- |
| dayjs | 處理時間 |
| lodash | 工具函式 |

\`\`\`ts
const a = 1;
\`\`\`

\`\`\`javascript=
const b = 2;
\`\`\`

> [!NOTE]
> 補充說明

> [!tip]
> 小技巧

> [!IMPORTANT]
>
> 自成一段的標記

> [!WARNING]
> **粗體**開頭

> [!CAUTION]
> 危險操作

> 一般引言

> [!NOTE] **同一行**還有文字

<div class="raw">整塊 HTML</div>

這是<b>文字</b>。<!-- 註解 -->

[危險連結](javascript:alert(1))
`;

const slots = (name: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-slot="${name}"]`),
];

// A synchronous act drops the retry of a component suspended with use().
const renderDocument = () =>
  act(async () => render(<MarkdownRenderer>{DOCUMENT}</MarkdownRenderer>));

describe('MarkdownRenderer', () => {
  it('shows every fence as a code block labelled with its language', async () => {
    await renderDocument();

    expect(
      slots('code-block-content').map(content => content.textContent)
    ).toEqual(['const a = 1;', 'const b = 2;']);
    expect(
      slots('code-block-language').map(label => label.textContent)
    ).toEqual(['ts', 'javascript']);
  });

  it('lets the keyboard reach a scrollable table', async () => {
    const user = userEvent.setup();
    render(<MarkdownRenderer>{'| a |\n| --- |\n| b |'}</MarkdownRenderer>);

    await user.tab();

    expect(screen.getByRole('table').parentElement).toHaveFocus();
  });

  it('renders a table with every row', async () => {
    await renderDocument();

    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(
      3
    );
  });

  it('links a Chinese heading to its own id', async () => {
    await renderDocument();

    const heading = screen.getByRole('heading', { name: /^表格與清單/ });
    const anchor = within(heading).getByRole('link', {
      name: 'Direct link to 表格與清單',
    });
    expect(heading.id).toBe('表格與清單');
    expect(anchor).toHaveAttribute('href', `#${heading.id}`);
    expect(anchor).toHaveTextContent('#');
  });

  it('turns alert blockquotes into callouts and drops the marker', async () => {
    await renderDocument();

    expect(
      screen
        .getAllByRole('note')
        .map(callout => [
          callout.dataset['variant'],
          callout.querySelector('[data-slot="alert-title"]')?.textContent,
          callout
            .querySelector('[data-slot="alert-description"]')
            ?.textContent?.trim(),
        ])
    ).toEqual([
      ['info', 'Note', '補充說明'],
      ['tip', 'Tip', '小技巧'],
      ['info', 'Important', '自成一段的標記'],
      ['warning', 'Warning', '粗體開頭'],
      ['danger', 'Caution', '危險操作'],
    ]);
    expect(
      document.querySelector('[data-slot="alert-description"] p:empty')
    ).toBeNull();
  });

  it.each([
    ['the marker', '> [!NOTE]\\\n> 第一行\\\n> 第二行'],
    ['the first body line', '> [!NOTE]\n> 第一行\\\n> 第二行'],
  ])('keeps the whole body when a hard break follows %s', (_, markdown) => {
    render(<MarkdownRenderer>{markdown}</MarkdownRenderer>);

    expect(slots('alert-description')[0].innerHTML.trim()).toBe(
      '<p>第一行<br>\n第二行</p>'
    );
  });

  it('leaves other blockquotes alone', async () => {
    await renderDocument();

    expect(
      screen
        .getAllByRole('blockquote')
        .map(blockquote => blockquote.textContent?.trim())
    ).toEqual(['一般引言', '[!NOTE] 同一行還有文字']);
  });

  it('drops raw HTML but keeps the text between inline tags', async () => {
    const { container } = await renderDocument();

    expect(screen.getByText('這是文字。')).toBeInTheDocument();
    expect(container.querySelector('b, .raw')).toBeNull();
    expect(container).not.toHaveTextContent('註解');
    expect(container).not.toHaveTextContent('<');
  });

  it('neutralises javascript: links', async () => {
    await renderDocument();

    expect(screen.getByText('危險連結')).toHaveAttribute('href', '');
  });

  it('adds no anchor to the hidden footnotes heading', () => {
    render(<MarkdownRenderer>{'文字[^1]\n\n[^1]: 註腳'}</MarkdownRenderer>);

    const heading = screen.getByRole('heading', { name: 'Footnotes' });
    expect(within(heading).queryByRole('link')).not.toBeInTheDocument();
  });

  it('forwards wrapper props next to the prose class', () => {
    render(
      <MarkdownRenderer className='max-w-prose' id='article'>
        文字
      </MarkdownRenderer>
    );

    const [wrapper] = slots('markdown-renderer');
    expect(wrapper).toHaveClass('typeset', 'max-w-prose');
    expect(wrapper).toHaveAttribute('id', 'article');
  });
});
