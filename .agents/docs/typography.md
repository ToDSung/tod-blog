# Page layout rules for this blog

For spacing, type size, line length, line height, line breaks, and mixed Chinese and Latin text, follow the global `~/.claude/skills/readable-layout/SKILL.md` and its `references/web.md`. Check the result by the Verification sections of both files. This file holds only this blog's own rules, and they win over the global ones.

- For a component's type size, spacing, and outline, follow section 6 of [ui-conventions.md](ui-conventions.md).
- Article body styles live in `packages/ui/src/styles/typeset.css`. Do not override them on a page.
- The article area, the resume page, and the Navbar share a maximum content width of 64rem. Their left and right edges line up at viewport widths of 640px and up.
- Draw no divider between content blocks: do not separate items with `divide-y`, `border-t`, or `hr`. A component's own edge is exempt, such as a Card outline or a tab underline.
