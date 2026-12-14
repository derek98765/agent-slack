# Local TODO format

Use `# TODO` for a new backlog. Keep existing section headings, including feedback
dates, and use this table within each section that contains tasks:

| Status | Task | Solution |
| --- | --- | --- |
| Open | Describe the change and expected behavior. | |

- Use `Open`, `Blocked`, `Partial`, or `Done` for completion status. A task with an
  approved solution stays open until completion is verified. Select open rows
  for execution. Include blocked or partial rows when the owner asks to retry
  them or the recorded blocker is resolved.
- Put the approved fix in `Solution`, or link to its full text or approved
  design plan. An empty cell means the builder can decide how to implement the
  task within its scope. Keep builder-made plans and QA notes in task details.
- Keep cells on one line and escape literal pipes. Link from the Task cell to
  a heading in the same file for longer requirements, references, metadata, or
  notes. Use distinct headings so links stay stable.
- When capturing, cleaning up, or recording an approved solution in an older
  `TODO.md`, convert task checkboxes or numbered task blocks to rows. Preserve
  titles, task numbers, original dates, checked
  status, partial or blocked status, effort, branch, approval metadata,
  links, requirements, and verification notes. Move recorded solutions to
  the Solution cell or link to their full text. Keep nested checkboxes that
  describe steps or acceptance criteria in the task details.
- Respect a backlog path explicitly named by the owner. For local workflows
  without a named path, prefer the root `TODO.md`, then the project's configured
  local backlog if one exists. During migration, readers can still use the
  original checklist or numbered blocks. If two files contain active work,
  surface the ambiguity before migrating or combining them.
