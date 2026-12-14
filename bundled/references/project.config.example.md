# Project config — TEMPLATE

Copy this file to `<project-root>/.claude/project.config.md` and fill in the
values for **this** project. The global `project-manager` agent and its skills
(`triage-issues`) read their IDs from that file.

**This is a template only.** It is never read directly — the real, filled-in
copy lives in each project's `.claude/` folder, next to the code it describes.
If a project has no `project.config.md`, the agent must STOP and ask for one —
it must never fall back to another project's IDs.

Delete this line and everything above it when you create a real config. ↓↓↓

---

# Project config — <PROJECT NAME>

Single source of truth for this project's issue-intake wiring. Edit values here;
the global agent/skills reference them by name.

## Owner

- `OWNER` — <name> / Slack user_id `<Uxxxxxxxx>` (who to report to).
- `WATCHED_USER_ID` — Slack user whose mentions/DMs we care about (usually the
  owner): `<Uxxxxxxxx>`.

## Slack workspace

- `SLACK_WORKSPACE_URL` — base for building message permalinks, e.g.
  `https://<workspace>.slack.com`.

## Dev server (optional — for downstream code/QA agents, not project-manager)

- `DEV_SERVER_URL` — local dev server, e.g. `https://local.<project>.ai`
  (agents may start one per branch or worktree).

## Notion

- `TASK_BOARD_PAGE_URL` — the task board page: `<url>`.
- `SCAN_LOG_PAGE_URL` — the scan-log database page: `<url>`.
- `SCAN_LOG_DATA_SOURCE_ID` — the scan-log's data source id (rows written here):
  `<uuid>`.

## Notion schema (optional)

Which column on this project's task board plays each role. **Omit this whole
section if the board uses the default columns.** Full rules, field list and
defaults: `<bundle>/references/notion-board-schema.md`.

Columns (`-` = the board has no such column; leave a row out to use the default):

| Field | Column | Values (only if different from the defaults) |
|---|---|---|
| title | Title | |
| first_reported | First reported | |
| task_type | Task type | UI bug fix=<yours>, New design=<yours>, Copywriting=<yours> |
| severity | Severity | P0=<yours>, P1=<yours>, P2=<yours>, P3=<yours> |
| type | Type | |
| effort | Effort | |
| progress | Progress | Not started=<yours>, In progress=<yours>, Pending review=<yours>, QA failed=<yours>, Done=<yours> |
| approval | Approval status | Approved=<yours>, Pending approval=<yours> |
| description | Description | |
| solution | Solution | |
| raisers | Raised by | |
| branch | Branch | |
| commit | Commit | |
| source | Source | |
| original_message | Original message | |
| reported | Reported | |
| product_spec | Product spec | |

Initial values for a new row, by `task_type` (values are the defaults above):

| task_type | approval | progress |
|---|---|---|
| Copywriting | Approved | Not started |
| UI bug fix | Pending approval | Not started |
| New design | Pending approval | Not started |

## Slack sources (`SOURCES`)

Channels/DMs to scan, and the per-source mention filter.

| Source | Channel ID | Filter |
|---|---|---|
| #<channel> | `Cxxxxxxxxxx` | only @-mentions of `WATCHED_USER_ID` \| all messages |
| watched user self-DM | `WATCHED_USER_ID` (user_id is the self-DM channel_id) | all messages |

### Known 1:1 DM channel IDs
Read directly (search can silently drop DMs — see the scan stage (triage-issues/references/scan-slack.md) Step 1).

- `Dxxxxxxxxxx` — @handle (`Uxxxxxxxx`)

### Known group DM (mpim) IDs
Only process messages @-mentioning `WATCHED_USER_ID`.

- `Cxxxxxxxxxx` — <members>

## Scope notes (optional)

- Anything out of scope for this project (e.g. a separate channel to never scan).
