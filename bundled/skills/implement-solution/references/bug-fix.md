# Bug-fix mode — implement one task

Read after `implement-solution/SKILL.md`, which holds the shared rules, config, branch
and report rules. Covers `UI bug fix` and `Copywriting` tasks. `New design` tasks never
come here — they go to design mode.

Implement **one task**, then report back what you built. The task source is a local file by default, or a Notion task board, set
by `task_source` in the project config.

- **One task at a time**, unless the caller hands you a group of small changes
  to build together. No cross-task ordering. If an
  orchestrator invokes you, it picks the task and may call you again for
  re-fix rounds.
- **Read-only on the task file.** If the task came from a file, do not tick
  boxes or edit it — report progress back instead. In Notion mode the only
  field you write is `Commit`; never set `Progress`.
- **Can be invoked again for the same task** — once for the initial
  implementation, then per re-fix round with a specific issue list. Fix only
  what's listed; see Step 3.

## Configuration

Read `.claude/fix-workflow.config.md` at the project root first. The template is
`<bundle>/skills/implement-solution/references/fix-workflow.config.template.md`. If the config
doesn't exist, fall back as noted or ask the caller.

- `TASK_SOURCE` — `task_source` from the config: `file` by default, or `notion`.
- `TASK_FILE` — the local backlog selected by the shared TODO format.
  Default: `TODO.md` at the project root.
- `TASK_BOARD_PAGE_URL` — in notion mode, the Notion task board page, from
  `.claude/project.config.md`. If it's missing, stop and ask — never guess.

`BRANCH_SOURCE`, `PROTECTED_BRANCHES` and `PACKAGE_MANAGER` are in
`implement-solution/SKILL.md`.

### Step 1 — Resolve the one task

You do not scan a set — the task arrives one of three ways. The prompt wins.

- **From the prompt** — an explicit task, or a **re-fix** task plus an itemized
  issue list. Use it directly.
- **From `TASK_FILE`**, when `TASK_SOURCE = file` or the caller names a local
  task — use the named row. For a direct request to implement approved work
  from the backlog, pick the first open bug-fix or copy task with a recorded
  solution. Use the Solution cell and follow its links. A task with a blank
  cell can run when the caller approves it directly or dispatches it from
  the loop. For a legacy numbered backlog, read the `Solution:` block and
  its checkboxes. The backlog is read-only for the builder.
- **From the Notion board**, when `TASK_SOURCE = notion` — the caller hands you one
  task's row or Notion ID — if only the ID was given, fetch the row via `notion-fetch` on
  `TASK_BOARD_PAGE_URL`; you don't select tasks.
  Confirm it's ready: `Approval status` = **Approved** and `Progress` =
  **Not started**, and `Task type` is **`UI bug fix`** or **`Copywriting`** —
  read the `Task type` select directly, don't re-infer it. `New design` tasks
  belong to design mode, never here. For `UI bug fix`, implement
  the recorded `Solution`. For `Copywriting`, implement the wording change
  directly — no approval or recorded solution needed. The column names here —
  `Approval status`, `Progress`, `Task type`, `Solution` and `Commit` — are the
  defaults; resolve them through `<bundle>/references/notion-board-schema.md`
  — skip fields the board lacks, and run its preflight check before the first
  Notion read or write.

Confirm the task is genuinely actionable, with clear intent and referenced files
that exist. A task with no Solution needs an obvious, straightforward fix. If
any of this is missing — or no task can be resolved — stop and report rather
than proceeding.

### Step 2 — Decide the working branch

**Re-fix call:** skip this step — the caller tells you the exact branch created
in the initial call. Check it out directly — it already exists locally and is
pushed — then go to Step 3.

**Initial call**, by the task's target branch:

- **Protected source** — `main`, `master`, empty, or a milestone branch like
  `milestone-2.8.0` — never commit directly. **Fork a fresh branch** off
  `BRANCH_SOURCE`, as in Case A.
- **Named branch** — any existing non-protected branch, e.g. `feature-xyz` —
  check it out directly with no forking, as in Case B.

### Step 3 — Check out and implement

1. `git fetch origin`
2. Check out the working branch:

   **Case A, fresh branch** — fork from the source:
   `git checkout -b <new-branch-name> origin/<BRANCH_SOURCE>`
   Name it short, lowercase, hyphenated, e.g. `fix-hero-cta-typo`.

   **Case B, named non-protected branch** — work on the existing branch:
   `git checkout -B <branch> origin/<branch>`
   - First confirm it exists exactly: `git rev-parse --verify origin/<branch>`.
   - If the name is missing, truncated, or only *looks* similar to a real
     branch — **do not guess.** Leave the task untouched and report the
     candidate branches so the caller can confirm which one.

   Either case: never commit or push to `main`, `master`, or a milestone branch.
3. Make the **minimal** change:
   - **Initial call** — follow the recorded solution and any implementation
     checklist. If the caller supplies only the approved task, apply the
     straightforward fix identified in Step 1.
   - **Re-fix call** — fix *only* the itemized issues. Do not rebuild or touch
     anything outside what was flagged.
4. For visual or layout work, follow `ui-design`, and `responsive-design` for
   smaller widths. Apply their patterns in code. The browser look is the
   self-check in `implement-solution/SKILL.md`. You may propose a new design
   token in `ui-design`'s format.
   Create it only after the owner approves.
5. Commit and push as set out under Commits in `implement-solution/SKILL.md`.
6. In Notion mode, write the short commit hash to the row's `Commit` column.

### Step 4 — Report back

Do not mark the task done and do not edit the task file In Notion mode, do not
set `Progress`. Report:
- Branch, short commit hash from `git rev-parse --short HEAD`, files changed, and
  any proposed tokens.
- Which task / which `- [ ]` items you addressed so the caller can update the
  list.
- **Re-fix call** — additionally note which issue numbers from the list you
  addressed, so the caller can hand a precise re-check to the reviewer.
- **Notion mode** — a `Copywriting` task is auto-approved and skips QA: say
  it's ready for `Done`. A `UI bug fix` task: say it's ready for review by the
  QA reviewer. The orchestrator sets `Progress` either way.

### Notes
- If a task references files that don't exist or is ambiguous, stop and report
  rather than guessing.
