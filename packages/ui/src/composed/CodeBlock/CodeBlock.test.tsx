import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { CodeBlockProps } from '@tod-workspace/ui/composed/CodeBlock';

import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';

const jsonGrammar = vi.hoisted(() => Promise.withResolvers<void>());

vi.mock('shiki/langs/json.mjs', async importOriginal => {
  await jsonGrammar.promise;
  return importOriginal();
});

const pythonGrammarLoaded = vi.hoisted(() => vi.fn());

vi.mock('shiki/langs/python.mjs', importOriginal => {
  pythonGrammarLoaded();
  return importOriginal();
});

vi.mock('shiki/langs/scss.mjs', () => {
  throw new Error('chunk failed to load');
});

const slot = (name: string) =>
  document.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const content = () => slot('code-block-content')!;

const tokens = () => [
  ...content().querySelectorAll<HTMLElement>('span[style*="--shiki-"]'),
];

// A synchronous act drops the retry of a component suspended with use().
const renderBlock = (props: CodeBlockProps) =>
  act(async () => render(<CodeBlock {...props} />));

const settleImports = () =>
  act(async () => {
    await vi.dynamicImportSettled();
  });

describe('CodeBlock', () => {
  // Runs first: a grammar loads once per file, and later tests use Python too.
  it('loads a grammar only when a block uses it', async () => {
    await renderBlock({ code: 'a', language: 'ts' });
    await waitFor(() => expect(tokens()).not.toHaveLength(0));
    await settleImports();
    expect(pythonGrammarLoaded).not.toHaveBeenCalled();

    await renderBlock({ code: 'a', language: 'python' });
    await settleImports();
    expect(pythonGrammarLoaded).toHaveBeenCalledOnce();
  });

  it('shows the plain code first, then tokens carrying both theme colors', async () => {
    const code = '{ "a": 1 }';
    await renderBlock({ code, language: 'json' });

    expect(content().textContent).toBe(code);
    expect(tokens()).toHaveLength(0);

    jsonGrammar.resolve();
    await waitFor(() => expect(tokens()).not.toHaveLength(0));
    for (const token of tokens()) {
      expect(token.style.getPropertyValue('--shiki-light')).toMatch(/^#/);
      expect(token.style.getPropertyValue('--shiki-dark')).toMatch(/^#/);
    }
  });

  it.each([
    'JS',
    'bash',
    'css',
    'html',
    'javascript',
    'js',
    'json',
    'jsx',
    'py',
    'python',
    'sh',
    'shell',
    'ts',
    'tsx',
    'typescript',
  ])('highlights %s', async language => {
    await renderBlock({ code: 'a { "b": 1 }', language });

    await waitFor(() => expect(tokens()).not.toHaveLength(0));
  });

  it.each([
    ['blank lines and indentation', '\n\nif (a) {\n\n    b();\n\t}\n\n'],
    ['CRLF line breaks', 'a();\r\n\r\n  b();\r\n'],
  ])('keeps the highlighted text identical with %s', async (_, code) => {
    await renderBlock({ code, language: 'ts' });

    await waitFor(() => expect(tokens()).not.toHaveLength(0));
    expect(content().textContent).toBe(code);
  });

  it.each([undefined, 'brainfuck'])(
    'leaves the code plain when the language is %s',
    async language => {
      await renderBlock({ code: 'const a = 1;', language });
      await settleImports();

      expect(content().textContent).toBe('const a = 1;');
      expect(tokens()).toHaveLength(0);
    }
  );

  it('leaves the code plain when the grammar fails to load', async () => {
    await renderBlock({ code: '$a: 1;', language: 'scss' });
    await settleImports();

    expect(content().textContent).toBe('$a: 1;');
    expect(tokens()).toHaveLength(0);
  });

  it('labels the block with the language as given', async () => {
    await renderBlock({ code: 'a', language: 'Brainfuck' });

    expect(slot('code-block-language')).toHaveTextContent('Brainfuck');
  });

  it('omits the label without a language', async () => {
    await renderBlock({ code: 'a' });

    expect(slot('code-block-language')).not.toBeInTheDocument();
  });

  it('copies exactly the code', async () => {
    const user = userEvent.setup();
    const code = '\n  const a = 1;\n\n';
    await renderBlock({ code });

    await user.click(screen.getByRole('button', { name: 'Copy code' }));

    expect(await navigator.clipboard.readText()).toBe(code);
  });

  it('lets the keyboard reach the scrollable code', async () => {
    const user = userEvent.setup();
    await renderBlock({ code: 'a' });

    await user.tab();
    await user.tab();

    expect(content()).toHaveFocus();
  });

  it('puts caller props and className on the wrapper', async () => {
    await renderBlock({ className: 'my-4', code: 'a', id: 'example' });

    expect(slot('code-block')).toHaveClass('my-4', 'bg-card');
    expect(slot('code-block')).toHaveAttribute('id', 'example');
  });
});
