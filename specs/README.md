# Writing specs

`specs/` holds the specs of work in progress and finished work. Each topic has one folder with two documents. `spec.md` says what to build and why. `plan.md` says how, who does it, and how to verify it. Use `specs/ui-library/` as the model.

For wording, follow the global `~/.claude/skills/tod-mode/references/zh-docs.md`, including its "Current state" section. This file sets only the structure and the rules specific to these two documents.

## Sections of spec.md

Write the headings in Chinese, as in the parentheses.

1. Title and status line: `Status: Draft v<n>（<date>，<one sentence on what it is waiting for>）`. Change it to `Approved` after the owner approves.
2. Goal and positioning (目標與定位): the problem, the users, and how the long-term direction sets design priorities.
3. Decision Log: the decisions in force.
4. Tech stack and versions (技術棧與版本): package, version, and notes. Record measured versions with the date and source of the measurement.
5. Architecture (架構): directory structure, wiring between packages, and constraints.
6. Functional and non-functional requirements (功能需求, 非功能需求): numbered `FR1`, `NFR1`, and so on, one sentence each.
7. Acceptance criteria (驗收標準).
8. Out of scope (範圍外): what this work leaves out, and which research to reread if it is picked up later.
9. Open questions (未決事項): what can be decided only during implementation.

## Sections of plan.md

1. A link to its `spec.md`.
2. Working rules (執行紀律) that apply to every task: test threshold, commit rules, and review method.
3. One section per Phase, each with a table of task number, task, and acceptance check.
4. A last row `<n>.R` in every Phase table: a review task run in a fresh context that gets only the acceptance criteria and the output locations.
5. Milestones and dependencies (里程碑與依賴): one ASCII diagram that shows which Phases can run in parallel.

## Rules

- Acceptance checks. Write each one as a command and its expected output, such as `pnpm exec eslint .` printing nothing, or as a string that the built HTML contains. State that the owner accepts subjective items such as visual quality. The agent does not grade them.
- Decision Log rows. Write number, decision, and reason. Number them `D1`, `D2`, and so on. Never renumber or reuse a number, because `plan.md` and commit messages cite it. When a decision changes, rewrite its row in place.
- Decision reasons. Write one or two sentences that tell the next agent what breaks if the decision is changed. Leave out who decided it, which version it replaced, the evaluation process, and the owner's preferences.
- Settled questions. Move the conclusion to the section where it belongs, then delete the question. When the list is empty, delete the section.
- Rejected options. Record one only if someone is likely to propose it again. Put it under 已評估不採用 in the out-of-scope section, as one line with a factual reason, preferably a measured result.
- Dates. Use a date only on the status line, for a measurement, or for a finished Phase.
- Finished Phase. Add ✅ and the completion date to its heading. Below the heading, write two or three lines on what was done and how it was verified.
- Spec before plan. Keep decisions and reasons only in the spec, and task order and assignment only in the plan. If implementation changes a decision, update the Decision Log first, then the plan.

## Life cycle

1. The owner approves the draft.
2. Implement it, with one or more commits per Phase, and write the facts you find back into the spec.
3. When every Phase is done, put the completion date on the status line. Keep the folder, because later work cites it.
