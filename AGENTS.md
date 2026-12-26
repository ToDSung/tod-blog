# AGENTS.md

Guidance for coding agents (Claude Code, Codex, Antigravity) working in this repository. Claude Code reads this via `CLAUDE.md`, which imports this file. Keep this file lean — details live in `.agents/docs/` and are loaded on demand.

This repo holds only project facts and project rules. How to delegate, choose a model, judge, verify, and change course comes from the global harness in `~/.claude`; do not copy those rules here. An agent that does not load it automatically reads `~/.claude/CLAUDE.md` first.

- Put a project fact or a rule learned from a mistake in this file or the matching `.agents/docs/` file, not only in one agent's private memory.
- Put one-off research and review reports in `.agents/research/`, outside the routing table below.
- Ask the user before changing `.agents/skills/`, `skills-lock.json`, or a husky hook.

## Read-on-demand routing

Load these ONLY when the trigger applies. Do not preload them all.

| When you are about to… | Read first |
| --- | --- |
| Add or modify a component under `packages/ui/src/` (including any `shadcn add`) | [.agents/docs/ui-conventions.md](.agents/docs/ui-conventions.md) |
| Change how a page or component in `packages/tod-blog` looks (layout, spacing, type size, line breaks) | [.agents/docs/typography.md](.agents/docs/typography.md) |
| Write or modify source code in any package (comments, JSDoc, `eslint-disable`, `@ts-expect-error`) | [.agents/docs/code-comments.md](.agents/docs/code-comments.md) |
| Add or edit an article under `packages/tod-blog/content/` (including filling in `related`) | [.agents/docs/writing-articles.md](.agents/docs/writing-articles.md) |
| Add a backend / API / server to this repo | [.agents/docs/backend-roadmap.md](.agents/docs/backend-roadmap.md) |
| Write or revise any document (`specs/`, `.agents/docs/`, READMEs) | [.agents/docs/writing-standards.md](.agents/docs/writing-standards.md) |
| Install, update, or edit a skill (`.agents/skills/`, `skills-lock.json`); never edit `.claude/skills/` — it is generated | [.agents/docs/skills.md](.agents/docs/skills.md) |

Prose written in this repo — internal documents and replies to the owner alike — follows that writing standard: Taiwan Traditional Chinese usage, sparing Markdown emphasis, every "done" backed by evidence. It builds on the `iso-24495-skill` plain-language skill; read the standard before writing a document, not after.

## Repository overview

pnpm workspace monorepo (`packages/*`) — ToD's personal blog and AI-development testbed. The owner primarily develops via AI agents and uses this repo to probe their limits; expect experimental branches and agent-authored code.

Never read these into context: `pnpm-lock.yaml` (694 KB), `node_modules/`, `out/`, `build/`, `.next/`. To check a dependency version, Grep the relevant `package.json`.

## Commands

Use **pnpm** from the repo root; target a package with `-F <name>`. Run local binaries with `pnpm exec <bin>`, not `npx`: the npm bundled with Node 24.24.0 fails to resolve pnpm-installed binaries on Windows (`MODULE_NOT_FOUND`).

Before reporting a change as done, run the checks for what it touched, from the repo root:

- JS/TS: `pnpm exec eslint .` is clean. ESLint loads only the config of the directory it runs in, so a rule that must gate commits or CI goes in a `files` block of the root `eslint.config.mjs`; a rule in `packages/*/eslint.config.mjs` does not fire from the root. Run `--fix` from the root too.
- `packages/leetcode`: the related tests pass (`pnpm -F leetcode test <path>`), or the whole suite when a file outside `src/` changed.
- `packages/tod-blog` pages: `pnpm -F tod-blog build` succeeds. The static export rejects server-only APIs, and only the build catches them.
- `packages/tod-blog` articles, Markdown under `content/` included: `pnpm -F tod-blog build` succeeds, then `node packages/tod-blog/scripts/check-articles.mjs` exits 0. The build catches invalid frontmatter and articles missing from `articles-index.json`; the script catches broken in-page links, missing images, and text that MarkdownRenderer drops. Neither checks links from one article to another, so check those targets by hand.

## Windows environment gotchas

This machine: Windows 11, Chinese locale (cp950), PowerShell 5.1 primary shell.

- Garbled output (`�` / boxes) from git or CLIs is an *encoding* artifact, not a failure. Check the exit code before reacting. For git, prefer `git log --oneline` / `--format=%s` and avoid piping Chinese text through `cmd`.
- PowerShell 5.1: no `&&` / `||` (use `A; if ($?) { B }`), no ternary/`??`/`?.`, default file encoding UTF-16 LE (always pass `-Encoding utf8` when writing files other tools will read), don't use `2>&1` on native executables.
- Prefer dedicated tools (Read/Grep/Glob/Edit/Write) over shell for file operations; use the Bash tool for POSIX one-liners like `diff -rq`.
- Paths: repo is `D:\code\tod-blog` (Git Bash: `/d/code/tod-blog`).
- **pnpm not on agent-shell PATH** (husky hooks need it — commit fails with exit 127 otherwise). In Claude Code, the `SessionStart` hook `.claude/hooks/session-env.mjs` puts the fnm install named by `.node-version` on PATH for every Bash call, so do not prefix commands with `export PATH=…`; if `command -v pnpm` still fails, the hook did not run — fall back to the manual export below. Other agents' Git Bash shells need it before `git commit`: `export PATH="/c/Users/user/AppData/Roaming/fnm/node-versions/v24.24.0/installation:$PATH"` (the version segment follows `.node-version`, the Node version fnm switches to in this repo). `gh` is installed and logged in, and the remote is SSH.

## Git hooks & commits

- **Commit only when the user asks.** This repo does not use commit-gate: do not run its `score`, and follow this section where it differs from the global git rules. Finish the change, verify it, report what you did, and leave the result in the working tree for the user to read; the user decides when it becomes a commit. The same holds for anything that rewrites or publishes history (`commit --amend`, `rebase`, `reset`, `push`). Subagents never commit; say so in the brief.
- **Commits follow tasks; follow-ups within a task are fixups.** A new task gets its own commit, of whatever type fits. On a branch not yet merged to `main`, a later change that belongs to an earlier task (a review round, a missed file, a tweak the owner asked for after seeing the result) is committed with `git commit --fixup=<sha>`, whatever its Conventional Commit type. Documentation-only changes (specs, `.agents/docs/`) may be folded together even across tasks. If it is unclear whether a change is a new task, ask the owner. When one change touches work from several commits, split it by origin (`git blame` on the parent), one fixup per target. Before rebasing, list every fixup → target pair (sha + subject) and wait for the owner's approval. Then run `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash $(git merge-base main HEAD)` and confirm with `git diff ORIG_HEAD HEAD` that the final tree is unchanged. Commits already on `main` are never rewritten.
- **Conventional Commits required** — enforced by commitlint (husky `commit-msg` hook).
- `pre-commit` runs lint-staged; if any staged file is under `packages/leetcode/`, it also runs `pnpm -F leetcode test --findRelatedTests` on those files, or the whole suite when one of them is outside `packages/leetcode/src/`. (`-F leetcode` filters by directory name and is equivalent to `-F @tod-workspace/leetcode` — both are valid; do not "fix" one into the other.) A failing related test blocks the commit. Never bypass hooks (`--no-verify`) without explicit user approval.
