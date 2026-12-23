import type { Meta, StoryObj } from '@storybook/react-vite';

import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';

const meta = {
  title: 'Composed/CodeBlock',
  component: CodeBlock,
  args: {
    className: 'max-w-2xl',
  },
} satisfies Meta<typeof CodeBlock>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    code: `interface Post {
  slug: string;
  tags?: readonly string[];
}

/** Newest first; drafts are dropped. */
export const loadPosts = async <T extends Post>(url: URL): Promise<T[]> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(\`Request failed: \${response.status}\`);

  return (await response.json()) as T[];
};
`,
    language: 'ts',
  },
};

export const Tsx: Story = {
  args: {
    code: `export const Counter = ({ start = 0 }: { start?: number }) => {
  const [count, setCount] = useState<number>(start);

  return (
    <Button disabled={count > 9} onClick={() => setCount(n => n + 1)}>
      Clicked {count} times
    </Button>
  );
};
`,
    language: 'tsx',
  },
};

export const JavaScript: Story = {
  args: {
    code: `// Matches fenced code blocks and keeps the info string.
const FENCE = /^\\x60{3}(\\w+)?$/gm;

export function* languages(markdown) {
  for (const [, language = 'text'] of markdown.matchAll(FENCE)) {
    yield language.toLowerCase();
  }
}
`,
    language: 'js',
  },
};

export const Jsx: Story = {
  args: {
    code: `export function PostList({ posts }) {
  return (
    <ul className='grid gap-2'>
      {posts.map(post => (
        <li key={post.slug}>&rarr; {post.title}</li>
      ))}
    </ul>
  );
}
`,
    language: 'jsx',
  },
};

export const Css: Story = {
  args: {
    code: `@media (min-width: 40rem) {
  .card > a:hover::after,
  [data-state='open'] {
    color: var(--brand, #4db6ac);
    margin: calc(100% - 2px) auto;
  }
}
`,
    language: 'css',
  },
};

export const Scss: Story = {
  args: {
    code: `@use 'sass:math';

$gap: 8px !default;

@mixin stack($size: $gap) {
  display: grid;
  gap: math.div($size, 2);
}

.card {
  @include stack;

  &:hover &__title {
    color: darken(#4db6ac, 10%);
  }
}
`,
    language: 'scss',
  },
};

export const Html: Story = {
  args: {
    code: `<!doctype html>
<html lang="en">
  <head>
    <style>
      body { margin: 0; }
    </style>
    <script type="module">
      console.log('embedded grammars work too');
    </script>
  </head>
  <body class="dark">Hello &amp; welcome</body>
</html>
`,
    language: 'html',
  },
};

export const Json: Story = {
  args: {
    code: `{
  "name": "tod-blog",
  "private": true,
  "workspaces": ["packages/*"],
  "engines": { "node": 24 },
  "license": null
}
`,
    language: 'json',
  },
};

export const Bash: Story = {
  args: {
    code: `#!/usr/bin/env bash
set -euo pipefail

for file in "$@"; do
  if [[ -f "$file" ]]; then
    echo "$(wc -l < "$file") lines in \${file##*/}" >> report.txt
  fi
done
`,
    language: 'bash',
  },
};

export const Python: Story = {
  args: {
    code: `@dataclass(frozen=True)
class Post:
    """A published article."""

    title: str
    views: int = 0

    def summary(self) -> str:
        return f"{self.title!r} was read {self.views:,} times"
`,
    language: 'python',
  },
};

export const Plain: Story = {
  args: {
    code: `No language, so no label and no highlighting.

  Indentation and blank lines stay, and a line that is much longer than the block scrolls sideways instead of wrapping onto the next line.
`,
  },
};
