# Notion board schema — fields, defaults, and how a project overrides them

The single source of truth for the task board's **fields**. Skills that read or
write the board (`triage-issues`, `plan-solution`, `implement-solution`,
`post-slack-update`, and the orchestrators) refer to a
column by its **field key** (left column below), never by a hard-coded Notion
property name. This file says how a field key becomes a real property name.

## Resolving a field key to a Notion column

1. Look in the project's `.claude/project.config.md` for a `## Notion schema`
   section. If it maps the field, use that column name (and that field's option
   values, if it lists any).
2. If the section is missing, or doesn't mention the field, use the **default
   column name** and **default values** in the table below. A project whose
   board matches the defaults needs no schema section at all.
3. A field mapped to `-` is **not on this board**. Skip it silently (never
   write it, never read it) and say in your report which fields were skipped.
   Only `title` can't be skipped.

Skills' prose still shows the default column names in backticks (`Approval
status`, `Commit`, …). Read those as "the column for this field" and resolve
them through this file. Never assume the default name exists on a board.

## Fields

| Field key | Default column | Type | Default values | Written by |
|---|---|---|---|---|
| `title` | Title | title | short one-line title | triage-issues |
| `first_reported` | First reported | date / text | ISO 8601 of earliest report | triage-issues |
| `task_type` | Task type | select | `UI bug fix` / `New design` / `Copywriting` | triage-issues |
| `severity` | Severity | select | `P0` / `P1` / `P2` / `P3` | triage-issues |
| `type` | Type | select | `UXUI` / `Product` / `Dev` | triage-issues |
| `effort` | Effort | select | `XS` / `S` / `M` / `L` / `XL` (empty at creation) | plan-solution (bug-fix mode) |
| `progress` | Progress | select / status | `Not started` / `In progress` / `Pending review` / `QA failed` / `Done` | triage-issues (init), then the orchestrators |
| `approval` | Approval status | select | `Approved` / `Pending approval` / `On hold` / `Out of scope` | triage-issues (init), then plan-solution |
| `description` | Description | text | canonical, deduped description | triage-issues |
| `solution` | Solution | text | proposed/approved solution (empty at creation) | plan-solution (bug-fix mode) |
| `raisers` | Raised by | text | all raisers, comma-separated | triage-issues |
| `branch` | Branch | text | branch name (`main` if none mentioned) | triage-issues |
| `commit` | Commit | text | commit hash (empty at creation) | implement-solution (bug-fix mode) |
| `source` | Source | url / text | permalink of the message that first raised the task | triage-issues |
| `original_message` | Original message | text | verbatim text of every raw comment | triage-issues |
| `reported` | Reported | select | `Yes` / `No` (empty = No) | post-slack-update |
| `product_spec` | Product spec | url | feature page under Product Specs (`New design` only) | plan-solution (design mode) |

Value meanings (what the skills' logic keys off), independent of the exact
strings a board uses:

- `progress`: `Not started` = nothing done; `In progress` = being worked;
  `Pending review` = built, awaiting QA/owner; `QA failed` = reviewer failed all
  rounds; `Done` = finished and verified.
- `approval`: `Approved` = cleared to implement; `Pending approval` = needs the
  owner's review; `On hold` = asked once, no spec yet (`New design` only);
  `Out of scope` = owner rejected it (the pipeline never selects or updates these).
- `task_type`: `UI bug fix` = a defect or change to something that exists;
  `New design` = new surface area; `Copywriting` = wording only.

A project that names the values differently lists them in its schema section
(see below); skills then write the project's strings, not the defaults.

## Project override format

Goes in `.claude/project.config.md`. Every part is optional.

```markdown
## Notion schema

Columns (use `-` if the board has no such column):

| Field | Column | Values (only if different from the defaults) |
|---|---|---|
| title | Name | |
| severity | Priority | P0=Urgent, P1=High, P2=Medium, P3=Low |
| task_type | Kind | UI bug fix=Bug, New design=Feature, Copywriting=Copy |
| approval | - | |
| progress | Status | Not started=Todo, In progress=Doing, Done=Shipped |

Initial values for a new row, by `task_type`:

| task_type | approval | progress |
|---|---|---|
| Copywriting | Approved | Not started |
| UI bug fix | Pending approval | Not started |
| New design | Pending approval | Not started |
```

- Write the default value on the left of `=` (the meaning the skills know) and
  the board's real string on the right. A value not listed uses its default.
- The **initial values** table replaces the built-in rule "Copywriting →
  Approved; everything else → Pending approval". Values in it use the
  *default* strings; they're translated through the mapping above. If it's
  missing, use the built-in rule.
- A field whose column is `-` ignores its initial value.

## Check the board before writing (preflight)

Before the first write or filtered read of a run:

1. Fetch the board's data source schema (the live property list and each
   select/status property's options). Skills that already fetch it (e.g.
   triage-issues write stage Step 2) reuse that.
2. For every field this run uses, confirm the resolved column exists with the
   right type, and every value the run will write exists among that column's
   options. Property names and option strings must match **exactly** —
   whitespace and case included.
3. **Any mismatch → stop before writing anything.** Report each one as
   `field → column "X" not found` or `field → value "Y" not an option of
   "X" (options: …)`, and ask the owner to fix the config or the board. Don't
   guess a near match.
4. Fields mapped to `-` are not a mismatch; they're skipped (see rule 3 above).

This replaces discovering a bad name halfway through a write
(`validation_error: Property "X" not found`).

## Adding a field

If you add or rename a field here, update the skills that read or write it
(search the skills folder for the field's default column name) and the
project-config template. Keep this table the only place field names are listed.
