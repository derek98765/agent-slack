# Fix Workflow Config — template

Copy this file to `<project>/.claude/fix-workflow.config.md` and fill in real
values. The global fix-workflow skills and agent — `plan-solution` in bug-fix mode,
`implement-solution` and `bug-fixer` — read it at the start of every run.

If a project has no config file, they discover what they can from
CLAUDE.md/AGENTS.md and the codebase, and ask the owner rather than guess.

## Task source

```
task_source: file                 # file | notion — where tasks live, file by default
pending_file: pending-issues.md   # file mode: optional source of raw bug reports
task_file: TODO.md                # file mode: shared backlog with optional solutions
```

With `task_source: notion`, tasks live on the Notion task board instead and
`pending_file` / `task_file` are unused. The board URL `TASK_BOARD_PAGE_URL`
comes from `.claude/project.config.md`.

In file mode, `start-todo-session` captures tasks in `TODO.md`. `plan-solution`
records approved solutions there. `execute-review-loop` sends tasks to builders
and records QA outcomes. Builders read their assigned task and report back.

## Git

```
package_manager: <yarn | npm | pnpm>
protected_branches: main, master   # never commit or push to these
branch_source: main                # fork work branches from this
```

## Owner

```
owner: <name>
```
