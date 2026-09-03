import { useTheme } from 'next-themes';
import { useEffect, useEffectEvent } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColorTheme } from '@tod-workspace/ui/theme/ThemeProvider';
import type { ReactNode } from 'react';

import ThemeProvider, {
  useColorTheme,
} from '@tod-workspace/ui/theme/ThemeProvider';
import ThemeToggle from '@tod-workspace/ui/theme/ThemeToggle';

interface ToolbarSyncProps {
  children: ReactNode;
  mode: string;
  theme: ColorTheme;
}

// ThemeProvider follows the OS and its own storage, so the toolbar is pushed into it.
const ToolbarSync = ({ children, mode, theme }: ToolbarSyncProps) => {
  const { setTheme } = useTheme();
  const { setColorTheme } = useColorTheme();

  // next-themes renews setTheme on every change, which would undo the toggle's pick.
  const applyMode = useEffectEvent(setTheme);

  useEffect(() => applyMode(mode), [mode]);
  useEffect(() => setColorTheme(theme), [theme, setColorTheme]);

  return children;
};

const meta = {
  title: 'Theme/ThemeToggle',
  component: ThemeToggle,
  decorators: [
    (Story, { globals }) => (
      <ThemeProvider>
        <ToolbarSync mode={globals['mode']} theme={globals['theme']}>
          <Story />
        </ToolbarSync>
      </ThemeProvider>
    ),
  ],
} satisfies Meta<typeof ThemeToggle>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
