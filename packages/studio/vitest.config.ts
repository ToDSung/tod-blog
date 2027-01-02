import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: {
      '@tod-workspace/ui': path.resolve(dirname, '../ui/src'),
      '@': dirname,
    },
  },
  test: {
    environment: 'jsdom',
    include: ['**/*.test.{ts,tsx}'],
    setupFiles: [
      path.resolve(dirname, '../ui/vitest.setup.dom.ts'),
      path.join(dirname, 'vitest.setup.ts'),
    ],
  },
});
