# Component conventions for packages/ui

This file covers the component folders under `packages/ui/src/`: `components/`, `composed/`, `motion/`, and `theme/`. `lib/` and `hooks/` hold modules, not components. They stay flat, and section 1 does not apply to them.

Decision D13 in [specs/ui-library/spec.md](../../specs/ui-library/spec.md) holds the decision. This file says how to apply it. Add a new rule to its matching section. If one sentence is enough, add no example.

## 1. File layout

1. Give each component one folder. The folder, the file, and the component share one PascalCase name: `src/components/Button/` holds `Button.tsx`, `Button.test.tsx`, `Button.stories.tsx`, and `index.ts`. Write `DropdownMenu`, not `dropdown-menu`.
2. A folder serves one component, sub-components included. `DropdownMenuItem` has its own `DropdownMenu/DropdownMenuItem/DropdownMenuItem.tsx` and `index.ts`, nested in the folder of the family's main component. Sub-components have no story or test of their own. The family shares `DropdownMenu.stories.tsx` and `DropdownMenu.test.tsx` in the main folder.
3. `index.ts` has exactly two lines that re-export the default and the named exports. It holds no implementation and does not aggregate other components:

   ```ts
   export { default } from './Button';
   export * from './Button';
   ```

   The family's main component is the one exception. After those two lines, its `index.ts` re-exports each sub-component's default by name (`export { default as DropdownMenuItem } from './DropdownMenuItem';`), then each props type (`export type { DropdownMenuItemProps } from './DropdownMenuItem';`). Sort each block a-z by component name. A family is used as a whole, so this barrel does not hurt tree-shaking. A single sub-component also has its own subpath (`@tod-workspace/ui/components/DropdownMenu/DropdownMenuItem`), because the `./components/*` pattern in `package.json` covers nested paths.
4. Never add a package-level barrel (spec §7). Each component is its own subpath, which keeps tree-shaking working.
5. Import across folders by package subpath, down to the component name: `import Button from '@tod-workspace/ui/components/Button';`. The `exports` field in `package.json` maps it, so do not repeat the file name.
6. Every exported component has one test file and one story file. The main component's files cover its sub-components. A provider component with no visual output has no story. Section 5 holds the rules for both files.
7. Decide whether to extract a function, hook, or constant by the global `principle-extraction-boundary` skill. Code that one file uses stays in that file and is not exported. Wanting to test it separately is not a reason to move it.
8. Put extracted code in the component's folder, not in a shared `src/lib`. Constants go in one `constants.ts`. Utilities and hooks each get a folder with an `index.ts` (`utils/`, `useColorTheme/`). `utils/` holds one function per file, and the file has the function's name. A context lives with the hook that reads it. These files import each other by relative path. If other components need them, re-export them from the component's `index.ts` in a separate block after its two lines. Do not re-export internal ones.
9. Do not create a private sub-component or hook only to split a file. A provider component holds its own state, effects, and context value in one component with one JSX block, and exports only the hook that reads the context. A component handed to another package to render, such as `table` in the `components` map of react-markdown, is a real component. Give it its own folder by item 2. Do not write it inline in the map, and do not re-export it from the family's `index.ts`.

## 2. Code format

1. Write components, hooks, and module-level utilities as arrow functions, never as `function` declarations.
2. Import each React API by name. Do not write `import * as React from 'react'` or `React.ComponentProps<'button'>`. Import types with `import type`.
3. Export in place. The main component's `export default` is the last line of the file. Everything else is `export const` at its declaration. Do not write a trailing `export { … };` block. Re-exports in `index.ts` are exempt.
4. Each file has only one default export.
5. Declare props as `interface <ComponentName>Props` directly above the component. Do not use an inline parameter type or `type`. When wrapping an element or a primitive, chain it with `extends`:

   ```tsx
   export interface ButtonProps
     extends ComponentProps<'button'>,
       VariantProps<typeof buttonVariants> {
     asChild?: boolean;
   }
   ```

   A sub-component that only forwards props still declares its interface, with `extends` and no members. Always `export` the props interface in place, so that a consumer can extend it, as `IconButton` extends `ButtonProps`.
6. Sort props a-z, then event handlers (names that start with `on`) a-z. `key` and `ref` come first. Use the same order in the type declaration, the destructured parameters, and the JSX. Sort `data-*` and `aria-*` with the other props.

## 3. After the shadcn CLI

Import `cn` from the npm package [`cn`](https://github.com/shadcn-ui/cn), as the upstream registry does: `import { cn } from 'cn';`. The shadcn author maintains it as a replacement for `clsx` plus `tailwind-merge`. Do not write a wrapper. `src/lib/` has no util. `aliases.utils` in `components.json` is only a placeholder, because the CLI schema requires `components` and `utils`.

Run the CLI only with `--dry-run` and `--view`, and write the files yourself from the source it prints. Without those flags, `shadcn add` writes files in its own layout, and it adds dependencies to `packages/ui/package.json` and `pnpm-lock.yaml` without review.

`--view` prints `src/components/<kebab-case>.tsx` with `function` declarations. Convert it every time:

1. Create `src/components/<PascalCase>/` and write the content as `<PascalCase>.tsx`.
2. Apply section 2: use arrow functions, remove the React namespace, delete the trailing export block, move inline props types into an `interface`, and sort the props. Do not export cva constants such as `buttonVariants` that only the component uses (section 1, item 7).
3. Split a compound component by section 1, item 2: one nested folder per sub-component. Add `'use client'` and only the imports each file uses. The main component's `index.ts` becomes the family barrel.
4. Add `index.ts`, `<PascalCase>.test.tsx`, and `<PascalCase>.stories.tsx`.

Before acceptance, run `git status --porcelain`. It must list only files in the new component folder, and neither `packages/ui/package.json` nor `pnpm-lock.yaml`. `pnpm exec eslint . --fix` fixes the mechanical parts of section 2 (see section 4). Fix the rest by hand. The component passes when `pnpm exec eslint .` prints nothing, and `pnpm -F @tod-workspace/ui typecheck` and `pnpm -F @tod-workspace/ui test` pass.

## 4. Enforcement

The lint rules for this file are in the `packages/ui/src/**` block of the root [eslint.config.mjs](../../eslint.config.mjs). They cover arrow functions, the React namespace, trailing export blocks, prop order in JSX, and the React and React Hooks presets.

- To read external state such as localStorage or a DOM attribute into a component, use `useSyncExternalStore`. Do not copy it into state with an effect. [ThemeProvider.tsx](../../packages/ui/src/theme/ThemeProvider/ThemeProvider.tsx) is an example.
- Put every rule in the root config, not in `packages/ui/eslint.config.mjs`. ESLint reads only the config of the directory it runs in, and lint-staged and CI run from the repo root. The package config holds only the parser wiring for runs from the package folder.
- Never run `pnpm exec eslint --fix` from `packages/ui`. The package config puts `@tod-workspace/ui/*` in a different import group, so one `--fix` reorders the imports of the whole `src/` tree into an order that the root config rejects.

Only review checks these rules:

- The file layout in section 1. If violations become frequent, propose `eslint-plugin-check-file`.
- The extraction rule in section 1, item 7. No lint rule detects a function with one caller, and `knip` finds only exports with no use.
- The `interface` name and position in section 2, item 5.
- Prop order in type declarations and destructured parameters. `react/jsx-sort-props` reads only JSX. `eslint-plugin-perfectionist` could check it, but this repo does not use that dependency.
- The test files and test rules in section 5, and the visual baselines in section 6, items 4 and 5. The review in section 7 covers them. Its `class-inventory.mjs` script lists which components use each class value, so two values in one class family stand out.

## 5. Tests

Assertions live only in vitest files. Storybook only displays components (spec D11).

1. Put component tests in `<PascalCase>.test.tsx` in the component's folder. They run in jsdom with React Testing Library. Query by role and accessible name (`getByRole`), and add no test id. For a layout slot with no role, such as a Header or Footer `div`, query its existing `data-slot`. Test sub-components in the main component's test file, rendered in a real composition.
2. If a test needs real CSS, such as computed styles or token values, name it `<name>.browser.test.tsx`. It runs in the browser project through Playwright. Name a test of pure logic `<name>.test.ts`. It runs in node. The three patterns match the three projects in `vitest.config.ts`, and `pnpm -F @tod-workspace/ui test` runs them all.
3. Put stories in `<PascalCase>.stories.tsx` in the component's folder, with at least a `Default`. The main component's file covers its sub-components. Use general English sample text (`Email`, `Preview`, `Cart`) in stories and tests, never terms of the app or feature that uses the component.
   - Write no play function and no assertion.
   - Show only this component's own props, with one story per variant and one per state. A component with no variants has only `Default`.
   - Give `size` no story of its own. In the meta, set its `argTypes` to a `select` control whose `options` list every size, and set `args` to `md`. If `size` belongs to a sub-component such as `SelectTrigger`, declare an `interface` for the meta type that adds the sub-component's `size`, and pass it on in `render`.
   - Do not combine the component with others only to make a style visible. Leave such combinations to real composed components.
   - A provider component with no visual output has no story.
4. Add stubs for browser APIs that jsdom lacks (Pointer Events, `matchMedia`, `ResizeObserver`, `IntersectionObserver`) only in `vitest.setup.dom.ts`. The `IntersectionObserver` stub reports every observed element as in view, because jsdom has no layout.
5. Before a test reopens a Radix menu, wait for the previous menu to leave the DOM. Otherwise the next click is lost. See `selectItem` in [ThemeToggle.test.tsx](../../packages/ui/src/theme/ThemeToggle/ThemeToggle.test.tsx).
6. Add no automated accessibility checks, and do not install `@storybook/addon-a11y` (D11e).
7. Test only this component's own code: classes, defaults, prop mapping and forwarding, and how sub-components compose. Do not retest what Radix provides (open and close, focus management, Escape, outside click, aria attributes), native browser or jsdom semantics, or the values Tailwind computes from a class. The one exception is a wiring test. Each family that wraps a primitive keeps one test that fails when a bare element replaces the primitive.
8. Assert a class string only if it is a decision of this repo, written in spec §2 or §5, such as the overlay and shadow in D16. Use `toHaveClass` in jsdom. Write a browser test only for behavior that needs real layout, such as breakpoints, grid placement, or centering. Do not measure the value of a fixed class, such as `min-w-45` as 180px.
9. Probe every new or rewritten test once. Remove the line it protects, confirm that only this test fails, and restore the line. Use `.agents/skills/ui-component-review/scripts/probe.sh`, which backs up and restores the file. Do not restore with `git checkout`, because the component may not be committed yet.

## 6. Component API and visual baselines

1. Sizes are `sm`, `md`, and `lg`. The default is `md`. There is no `xs`. Write the same default in cva `defaultVariants` and in the destructured parameter.
2. For a button with only an icon, use `IconButton`. Do not make a `Button` square with `className`. `IconButton` is a `Button` plus `size-*` and `p-0`, and it reuses `buttonVariants`, so button styles have one source.
3. `aria-label` is a required prop of `IconButton`, enforced by its type, because it has no visible text for an accessible name.
4. Focus and invalid rings are 2px (`focus-visible:ring-2`, `aria-invalid:ring-2`) on every interactive component, including Checkbox, RadioGroup, Switch, and Slider. The Slider thumb's hover and active halo is also 2px. shadcn upstream uses 3px, so change it when you copy. Only CommandInput draws no focus ring (spec §5).
5. Components for typing text or picking a value (Input, Textarea, SelectTrigger, InputGroup) have a minimum width of `min-w-45` (180px). Fixed-size controls (Checkbox, RadioGroup, Switch) and Button, whose width follows its text, do not.
6. A panel with a background (Card, Alert, DialogContent, AlertDialogContent, floating content) is outlined with `ring-1 ring-foreground/10`, not `border`. There are two exceptions. SheetContent touches the viewport edge and draws a `border` only on its inner side. TooltipContent has an inverted background and draws no outline (spec §5).
7. When a component sizes the icons inside it, include `:not([class*='size-'])` in the selector, as in `[&_svg:not([class*='size-'])]:size-4`, so that the caller's `size-*` wins. Do not force it with `!`.
8. Clickable rows (AccordionTrigger, TabsTrigger, and the items of menus, Select, and Command) use `rounded-md`.
9. `Button` sets no default `type`, as in upstream and the browser, so a submit button in a form needs no extra prop. `InputGroupButton` defaults to `type='button'`, because it sits inside a field and must not submit the form.
10. Menu panels:
    - DropdownMenuContent and SelectContent have a minimum width of `min-w-36`. DropdownMenuContent does not lock to the trigger's width, because the trigger is often an `IconButton`.
    - Their Labels are not bold. Their Separators have `pointer-events-none`.
    - The panel has its own `p-1` (on the Viewport in SelectContent), so items do not touch the edge. SelectGroup adds no padding.
    - SelectContent defaults to `position='popper'` and `align='start'`, like DropdownMenuContent. Upstream defaults to `item-aligned` and `center`.
    - A disabled SelectTrigger has `disabled:bg-input/50`, like Input.
    - Command rows, group headings, and separators use the menu values: `gap-1.5 px-1.5 py-1` and a `bg-accent` selected state for an Item, and `px-1.5 py-1 text-xs` for a Label. Spec §5 lists the differences.
11. Text fields:
    - Input, Textarea, and CommandInput use `text-base` (16px) below `md` and their own size from `md` up, so that iOS does not zoom on focus. SelectTrigger takes no typed text, so its type size has no breakpoint.
    - Input is a single line of fixed height with `py-1`. Do not align it with the multi-line Textarea.
    - The `sm` Input has `px-2`. The leading icon of InputGroup relies on that value to line up with the text start of a plain Input, and `InputGroup.browser.test.tsx` measures it. Change both together.
    - A disabled Input or Textarea does not get `disabled:pointer-events-none`. Without it, `disabled:cursor-not-allowed` shows, and long text can still be scrolled and selected.
    - Textarea grows with its content through `field-sizing-content`. `rows` does not affect its height, so it has no `Rows` story.
12. Slider:
    - It has no `size`. The thumb is `size-3` and the track is 4px thick.
    - The thumb is a literal `bg-white`, not a token. The dark theme's track is dark, and a background token would make the thumb blend into it.
    - With neither `value` nor `defaultValue`, it draws one thumb.
    - The root and the thumbs are `span` elements, so write disabled styles with `data-disabled:`. `disabled:` has no effect on them.
    - `role="slider"` is on the thumb. With one thumb, `aria-label` and `aria-labelledby` go to the thumb. With several, the root has `role="group"` and takes that name, and the thumbs keep Radix's Minimum and Maximum.
13. Field:
    - A vertical `Field` uses `gap-1`, and its FieldLabel adds `mb-1`. This gives 8px from label to input, and 4px from input to description and from description to error, so the description stays close to its field.
    - A horizontal Field uses `gap-2`, and its label has no bottom margin.
    - In a vertical Field, the label is `text-[0.8rem]`, so it does not compete with the input. In a horizontal Field, the label is the option text and keeps Label's `text-sm`.
    - FieldDescription and FieldError use `text-xs leading-4`.
    - `FieldLabel` does not have upstream's option-card style. There is no `group/field-label`, and Checkbox, RadioGroupItem, and Switch do not carry `group-has-[:focus-visible]/field-label:*`.
14. A Header with a title and a description (DialogHeader, AlertDialogHeader, SheetHeader, PopoverHeader, CardHeader) is left-aligned, with `gap-1` between them. The Title is `text-base font-medium` without `leading-none`, so that a wrapped title does not overlap itself. CardTitle also has `leading-snug` (spec §5).
15. Text contrast is at least 4.5:1 in the hover state too, in all four theme combinations. `Button` and the link form of `Badge` must use the same hover background for these three variants, and `theme-tokens.browser.test.tsx` fails any change below the threshold:
    - `default`: `--primary` mixed with 15% black. Do not lower the opacity instead, because the lighter background makes the light text of the light `ocean` theme hard to read.
    - `secondary`: `--secondary` mixed with 5% `--foreground`.
    - `destructive`: `/10` at rest. On hover, `/15` in light mode and `/20` in dark mode. Above `/20`, dark mode falls below the threshold.

    The `outline` and `secondary` variants of `Button` use their hover background when `aria-expanded`, so that a menu button shows it is open.
16. If you change a border or a background with `dark:`, add `dark:` versions of that property's focus, open, selected, and invalid styles, such as `dark:border-input` with `dark:focus-visible:border-ring`. The compiled `dark:` rules come later and override a state style that has no `dark:` version. Test these styles in a `*.browser.test.tsx` under all four theme combinations, because jsdom does not show rule order.

## 7. Review before reporting

When a component is written and its checks pass, run the `.agents/skills/ui-component-review` skill before you report to the owner. Fix each finding that cites a written rule, and list the rest for the owner to decide. Write the owner's decision into this file or the spec in the same session. The next review reads only the files, and it will suggest undoing a decision that exists only in the conversation.
