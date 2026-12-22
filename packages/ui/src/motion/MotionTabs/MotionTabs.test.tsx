import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MotionTabsProps } from '@tod-workspace/ui/motion/MotionTabs';

import MotionTabs, {
  MotionTabsContent,
  MotionTabsList,
  MotionTabsTrigger,
} from '@tod-workspace/ui/motion/MotionTabs';

const renderTabs = (props: MotionTabsProps = { defaultValue: 'preview' }) =>
  render(
    <MotionTabs {...props}>
      <MotionTabsList className='list-class'>
        <MotionTabsTrigger className='trigger-class' value='preview'>
          Preview
        </MotionTabsTrigger>
        <MotionTabsTrigger value='code'>Code</MotionTabsTrigger>
        <MotionTabsTrigger value='docs'>Docs</MotionTabsTrigger>
        <MotionTabsTrigger disabled value='api'>
          API
        </MotionTabsTrigger>
      </MotionTabsList>
      <MotionTabsContent value='preview'>Rendered output</MotionTabsContent>
      <MotionTabsContent value='code'>Source code</MotionTabsContent>
      <MotionTabsContent value='docs'>Usage notes</MotionTabsContent>
      <MotionTabsContent value='api'>API reference</MotionTabsContent>
    </MotionTabs>
  );

const tab = (name: string) => screen.getByRole('tab', { name });

const indicators = () =>
  document.querySelectorAll('[data-slot="motion-tabs-indicator"]');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MotionTabs', () => {
  it('moves the active tab, its panel and focus with the arrow keys without console errors', async () => {
    const consoleError = vi.spyOn(console, 'error');
    const consoleWarn = vi.spyOn(console, 'warn');
    renderTabs();

    await userEvent.click(tab('Preview'));
    await userEvent.keyboard('{ArrowRight}');

    expect(tab('Code')).toHaveAttribute('data-state', 'active');
    expect(tab('Preview')).toHaveAttribute('data-state', 'inactive');
    expect(tab('Code')).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Source code');

    await userEvent.keyboard('{ArrowRight}');

    expect(tab('Docs')).toHaveAttribute('data-state', 'active');
    expect(tab('Docs')).toHaveFocus();

    await userEvent.keyboard('{ArrowLeft}');

    expect(tab('Code')).toHaveAttribute('data-state', 'active');
    expect(tab('Code')).toHaveFocus();
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it('draws a single indicator, inside the active tab and under its label', async () => {
    renderTabs();

    expect(indicators()).toHaveLength(1);
    expect(tab('Preview')).toContainElement(indicators()[0] as HTMLElement);
    expect(indicators()[0]).toHaveClass('-z-10', 'bg-background', 'shadow-sm');
    expect(indicators()[0]).toHaveClass(
      'group-data-[variant=line]/tabs-list:bg-foreground',
      'group-data-[variant=line]/tabs-list:group-data-vertical/tabs:inset-y-0',
      'group-data-[variant=line]/tabs-list:group-data-vertical/tabs:-right-1',
      'group-data-[variant=line]/tabs-list:group-data-vertical/tabs:left-auto',
      'group-data-[variant=line]/tabs-list:group-data-vertical/tabs:w-0.5'
    );

    await userEvent.click(tab('Docs'));

    expect(indicators()).toHaveLength(1);
    expect(tab('Docs')).toContainElement(indicators()[0] as HTMLElement);
  });

  it('follows a controlled value and reports the requested tab', async () => {
    const onValueChange = vi.fn();
    renderTabs({ value: 'code', onValueChange });

    expect(tab('Code')).toContainElement(indicators()[0] as HTMLElement);

    await userEvent.click(tab('Docs'));

    expect(onValueChange).toHaveBeenCalledWith('docs');
    expect(tab('Code')).toHaveAttribute('data-state', 'active');
    expect(tab('Code')).toContainElement(indicators()[0] as HTMLElement);
  });

  it('starts without an active tab when no value is given, then follows the first selection without warnings', async () => {
    const consoleError = vi.spyOn(console, 'error');
    const consoleWarn = vi.spyOn(console, 'warn');
    renderTabs({});

    expect(indicators()).toHaveLength(0);

    await userEvent.click(tab('Code'));

    expect(tab('Code')).toContainElement(indicators()[0] as HTMLElement);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it('keeps the panel of every inactive tab in the DOM for aria-controls', () => {
    renderTabs();

    for (const inactive of screen.getAllByRole('tab', { selected: false })) {
      expect(
        document.getElementById(inactive.getAttribute('aria-controls')!)
      ).toBeInTheDocument();
    }
  });

  it('fades the panel in from 8px below', async () => {
    renderTabs();
    const panel = screen.getByRole('tabpanel').firstElementChild as HTMLElement;

    expect(panel.style.opacity).toBe('0');
    expect(panel.style.transform).toBe('translateY(8px)');

    await waitFor(() => expect(panel.style.opacity).toBe('1'));
  });

  it('isolates the list and forwards caller-supplied props on the list and trigger', () => {
    renderTabs();

    expect(screen.getByRole('tablist')).toHaveClass('list-class', 'isolate');
    expect(tab('Preview')).toHaveClass(
      'trigger-class',
      'rounded-md',
      'outline-none',
      'focus-visible:ring-2',
      'data-active:text-foreground'
    );
    expect(tab('API')).toBeDisabled();
  });

  it('refuses to render a trigger outside MotionTabs', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() =>
      render(<MotionTabsTrigger value='preview'>Preview</MotionTabsTrigger>)
    ).toThrow('useMotionTabs must be used within <MotionTabs>');
  });
});
