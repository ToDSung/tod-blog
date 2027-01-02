# AGENTS.md

Guidance for coding agents (Claude Code, Codex, Antigravity) working in this repository. Claude Code reads this via `CLAUDE.md`, which imports this file. Keep this file lean — details live in `.agents/docs/` and are loaded on demand.

This repo holds only project facts and project rules. How to delegate, choose a model, judge, verify, and change course comes from the global harness in `~/.claude`; do not copy those rules here. An agent that does not load it automatically reads `~/.claude/CLAUDE.md` and `~/.claude/rules/machine.md` first.

- Put a project fact or a rule learned from a mistake in this file or the matching `.agents/docs/` file, not only in one agent's private memory.
- Write this file, `.agents/docs/`, `.agents/skills/`, and `specs/README.md` in English, without bold text.
- Write the documents of the code in English, such as the `README.md` and `API.md` of a package. Text that the UI shows stays in Chinese, and a quote of it in a document does too.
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
| Add a backend / API / server for the blog | [.agents/docs/backend-roadmap.md](.agents/docs/backend-roadmap.md) |
| Run, configure, or change Studio (`packages/studio`, `packages/studio-server`) | [packages/studio-server/README.md](packages/studio-server/README.md), then [specs/studio/spec.md](specs/studio/spec.md) |
| Write or revise a spec or plan under `specs/` | [specs/README.md](specs/README.md) |
| Install, update, or edit a skill (`.agents/skills/`, `skills-lock.json`); never edit `.claude/skills/` — it is generated | [.agents/docs/skills.md](.agents/docs/skills.md) |

This repo has no writing standard of its own. Before writing a document, read the global one: `~/.claude/skills/tod-mode/references/zh-docs.md` for a Chinese document, and the `writing-for-agents` skill as well for a document agents read, such as this file or `.agents/docs/`. Blog articles under `packages/tod-blog/content/` follow only `writing-articles.md`.

## Repository overview

pnpm workspace monorepo (`packages/*`) — ToD's personal blog and AI-development testbed. The owner primarily develops via AI agents and uses this repo to probe their limits; expect experimental branches and agent-authored code.

Never read these into context: `pnpm-lock.yaml` (694 KB), `node_modules/`, `out/`, `build/`, `.next/`. To check a dependency version, Grep the relevant `package.json`.

## Commands

Use pnpm from the repo root; target a package with `-F <name>`. Run local binaries with `pnpm exec <bin>`, not `npx`: the npm bundled with Node 24.24.0 fails to resolve pnpm-installed binaries on Windows (`MODULE_NOT_FOUND`).

Before reporting a change as done, run the checks for what it touched, from the repo root:

- JS/TS: `pnpm exec eslint .` is clean. ESLint loads only the config of the directory it runs in, so a rule that must gate commits or CI goes in a `files` block of the root `eslint.config.mjs`; a rule in `packages/*/eslint.config.mjs` does not fire from the root. Run `--fix` from the root too.
- `packages/leetcode`: the related tests pass (`pnpm -F leetcode test <path>`), or the whole suite when a file outside `src/` changed.
- `packages/tod-blog` pages: `pnpm -F tod-blog build` succeeds. The static export rejects server-only APIs, and only the build catches them.
- `packages/studio`: `pnpm -F studio typecheck`, `pnpm -F studio test` and `pnpm -F studio build` succeed. Never run a bare `next build` there: the build script also renames exported files, and without that the link to `/loras` opens an empty page on Windows.
- `packages/studio-server`: `cargo fmt --check`, `cargo clippy --all-targets --locked -- -D warnings` and `cargo test --locked` succeed, run from that folder. In Git Bash, `cargo` needs `export PATH="$HOME/.cargo/bin:$PATH"`. A changed endpoint also changes `API.md`, whose JSON examples the tests parse, and `packages/studio/api/types.ts`. `scripts/smoke.ps1` uses the GPU and real engines: run it only after the user has closed games and ComfyUI.
- `packages/tod-blog` articles, Markdown under `content/` included: `pnpm -F tod-blog build` succeeds, then `node packages/tod-blog/scripts/check-articles.mjs` exits 0. The build catches invalid frontmatter and articles missing from `articles-index.json`; the script catches broken in-page links, missing images, and text that MarkdownRenderer drops. Neither checks links from one article to another, so check those targets by hand.

## Windows environment gotchas

`~/.claude/rules/machine.md` holds the general rules for this machine. This section adds only what this repo needs.

- If git or another CLI prints garbled Chinese, check the exit code before reacting. The cp950 locale garbles the output of commands that succeeded. Do not pipe Chinese text through `cmd`.
- In PowerShell 5.1, do not use `2>&1` on a native executable.
- pnpm not on agent-shell PATH (husky hooks need it — commit fails with exit 127 otherwise). In Claude Code, the `SessionStart` hook `.claude/hooks/session-env.mjs` puts the fnm install named by `.node-version` on PATH for every Bash call, so do not prefix commands with `export PATH=…`; if `command -v pnpm` still fails, the hook did not run — fall back to the manual export below. Other agents' Git Bash shells need it before `git commit`: `export PATH="/c/Users/user/AppData/Roaming/fnm/node-versions/v24.24.0/installation:$PATH"` (the version segment follows `.node-version`, the Node version fnm switches to in this repo). `gh` is installed and logged in, and the remote is SSH.

## Git hooks & commits

- Branches merge into `main`. Never rewrite a commit that is already on `main`.
- Conventional Commits required — enforced by commitlint (husky `commit-msg` hook).
- `pre-commit` runs lint-staged; if any staged file is under `packages/leetcode/`, it also runs `pnpm -F leetcode test --findRelatedTests` on those files, or the whole suite when one of them is outside `packages/leetcode/src/`. (`-F leetcode` filters by directory name and is equivalent to `-F @tod-workspace/leetcode` — both are valid; do not "fix" one into the other.) A failing related test blocks the commit. Never bypass hooks (`--no-verify`) without explicit user approval.
