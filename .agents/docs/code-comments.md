# Code comments

This file covers source, test, and config files (`.ts`, `.tsx`, `.js`, `.mjs`) in every package. It does not cover Markdown.

Write no comment by default.

## 1. Comments to keep

Keep only the comments that the exception list in the global `~/.claude/agents/comment-sicko.md` allows. This repo has one more: the `no-empty` lint rule requires a comment in an empty `catch`, so give the reason there in one line.

## 2. Comments to delete

1. A restatement of what the code does.
2. The normal use of an official API. If the package's own docs say it, delete it.
3. Project architecture or a decision. It belongs in the spec's Decision Log or in `ui-conventions.md`.
4. A section banner, such as `// ---- helpers ----`. Split the file or the function instead.
5. Commented-out code.
6. JSDoc that repeats a name or a type. Write JSDoc only on a public API, for behavior its types cannot express: side effects, call order, or units.
7. Change history, such as "this used to be Z".

## 3. Form

1. Write one line, two at most. If it needs more, or if a rename or a split makes it unnecessary, rename, split the function, or move the text to the spec.
2. Write the reason, not a description of the code.
3. Put the comment directly above the line it explains, not at the end of that line.
4. Write in English, with no author, date, or emoji.
5. Give every `eslint-disable` a `-- reason`. Put the reason directly after `@ts-expect-error`. Use `@ts-expect-error` instead of `@ts-ignore`.
6. Put follow-up work in `specs/<topic>/plan.md` or an issue, not in a `TODO` or `FIXME`.

## 4. Enforcement

The root [eslint.config.mjs](../../eslint.config.mjs) checks suppressions, `TODO` comments, and, for `packages/ui/src/**` and `packages/studio/**` only, JSDoc. In Claude Code, the [lint-edited-file.mjs](../../.claude/hooks/lint-edited-file.mjs) hook runs that config after each edit. Other agents get the same errors from lint-staged at commit time, except for `.mjs` files, which only CI checks.

No lint rule can tell whether a free-text comment is needed. A reviewer checks every comment in the diff against sections 1 to 3.
