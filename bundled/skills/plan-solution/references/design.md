# Design mode — plan a feature and get screen-by-screen approval

Read after `plan-solution/SKILL.md`, which holds the shared rules. Step numbers are
referenced by other skills — keep them stable.

Turn a spec or brief into an approved plan **before any building starts**: read
the code that exists, plan the change together with the owner, and record the
plan with a status for every item. Planning only — never writes code, creates
a branch or touches the dev server. Once approved, the plan goes to
`implement-solution` in design mode or the `design-engineer` agent.

## Configuration

Read `.claude/project.config.md` at the project root. Everything is optional in
the default `file` mode; in `notion` mode a missing URL means stop and ask —
never guess one or reuse another project's.

- `PLAN_STORE` — `file` by default, or `notion`. Where the approved plan is saved.
- `DESIGN_VERSIONS` — `1` by default, or `3`. How many genuinely different plan
  versions to draft for large work. The owner can also ask for 3 per run.
- `PRODUCT_SPECS_PAGE_URL`, `TASK_BOARD_PAGE_URL` — in notion mode, the Product Specs
  page, with one sub-page per feature version, and the task board, whose
  `Product spec` column links to a feature's page. `Product spec` is the
  default name — resolve it through `<bundle>/references/notion-board-schema.md`;
  if the board has no such column, skip the pointer; run its preflight check
  before the first Notion write.
- `REF_DIR` — `ref/<feature-slug>/` with a lowercase, hyphenated slug. Local-only
  folder for downloaded reference images — never staged or committed.

Plan file in file mode: `plan-<feature-slug>.md` in the project root. Versions use
`plan-<feature-slug>-a.md`, `-b` and `-c`. Keep it untracked by adding the pattern
to `.git/info/exclude` — never edit `.gitignore` or stage it.

Shared rules: `.claude/skills/conventions.md` if the project has one, else
`<bundle>/skills/conventions.md`.

---

### Step 0 — Read the brief

The brief is a TODO item, a Notion page, a Google Doc, markdown, pasted text, or something
the owner just said. Read a linked spec in full — it, not a one-line task
description, is the source of truth. If it's broken, inaccessible or empty, stop
and report. If there's no spec and the owner only described the feature, take
that as the brief and ask for whatever you can't infer.

### Step 1 — Understand, think, size

1. **Read the existing code first.** Find the routes, pages, components and
   state the feature touches. Summarize in a few lines what exists today and
   what's reusable: the project's component library, design tokens, and DESIGN.md
   if it has one.
2. **Think like a designer, not just an implementer** — in your own reasoning;
   ask the owner only for what you can't infer. Don't guess product decisions
   such as error behavior or optional vs. required — a wrong IA costs more later than a
   wrong spacing value.
   - **Primary action** of each screen; everything else is secondary to it.
   - **Information architecture** — group content by relationship, not by order
     in the brief; what's primary, secondary, disclosed progressively.
   - **User flow** — entry to completion, with forward/back/exit/skip and
     success and error branches as part of the flow.
   - **Key states** — default, empty, loading, error, success, and edge cases such as very
     long text, zero items or max items.
   - **Layout strategy** per screen — pick deliberately between single column, split
     panel, grid or stepper; don't default to a card grid.
   - **Existing pages affected** — nav, entry points, related flows, separate
     from the new screens. Easy to miss.
3. **Size the change.**
   - **Small** — minor change, no new screen, flow or page structure. Write an
     implementation plan, a checklist of changes by file, get approval,
     persist it in Step 4, stop.
   - **Large** — new UI or screens, a new or redesigned flow, a redesigned page
     structure, or anything with multiple steps. Continue below.
   Say which you think it is and why; the owner can overrule.
4. **Reference research, optional, for large work.** If Mobbin tools are available
   such as `mcp__mobbin__search_flows` and `mcp__mobbin__search_screens`, do this once,
   shared across versions: 1–2 `search_flows` queries for the core journey
   with `limit: 5`, studying at least 3 and keeping 3–5, and, if the flows don't cover the central
   capability, one `search_screens` with `limit: 5-6`. One intent per query — never
   paste the whole spec; name a specific app to filter when relevant; set
   `platform` deliberately. References inform composition — never copy scope —
   and each choice they inform gets cited. **If any Mobbin call fails** after one
   retry, skip all reference research, flag it in Step 3 and persist the flag in
   Step 4. Never block planning on it.
5. **Versions for large work.** If `DESIGN_VERSIONS` is 3 or the owner asks,
   decide 3 genuinely different directions before drafting — each leading on a
   different axis: information architecture, user-flow shape, or layout
   strategy. All three solve the same spec, cover the same states and use only
   existing tokens/components; the divergence is structural, never styling or
   invented scope. Otherwise draft one plan.

### Step 2 — Draft the plan for large work

When deciding how many choices a step offers, where the main action sits, what
people must remember between screens or how long a step should feel, use
`<bundle>/references/ux-laws.md`.

Per version, produce:

**User flow** — a text diagram from entry to goal, with every screen/modal,
decision points, error/empty states that break the flow, and exits:

```
[Entry point]
  └── Step 1: <Screen — purpose, not just name>
        ├── [Happy path] → Step 2: <Screen>
        │     └── [Goal achieved: <description>]
        └── [Alternate / error] → Step X: <description>
```

**Information architecture** — an indented tree of sections, pages, key content
blocks, and global elements such as nav, modals, toasts and auth gates; note role
variations if any.

**Screens** — one block per screen, then its ASCII layout:

```
Screen N: <name> — <route>
- Purpose / Primary action / Key content / States / Layout strategy
- Reference: <app> — <mobbin_url> — <what to borrow>   or: commodity — none needed

<ASCII layout at desktop width; add a mobile sketch when the layout reshapes>
```

ASCII layouts use only components the project already has — never invent a new
one; ask first — and stay structural: regions, hierarchy, groupings, primary
action — not colors, fonts or pixel values.

**Existing pages to update** — `<page> — <what changes and why>`.
**Open questions** — anything unresolved. If Mobbin failed:
`⚠️ Mobbin references: skipped — <reason>`.

### Step 3 — Present and get approval

Only an explicit affirmative counts, such as "approve" or "yes go ahead" — not a
question, an agreeable comment, silence or an ambiguous emoji. When in doubt,
re-present.

- **Flow + IA first**, with all versions together if there are several. The owner
  approves, names versions such as "approve A and C" with any corrections, or asks
  for changes.
- **Then each screen, one at a time** — its brief and ASCII layout, per approved
  version. Wait for approval before showing the next screen.
- **Small work:** one approval of the implementation plan.
- **Anything else** — offer: **Ignore for now**, leaving the task where it is;
  **Revise**, asking what to change, updating and re-presenting; or **Manual plan**,
  taking the owner's own structure verbatim.

Each approved version is a final, independent plan; never silently pick one
when the owner names several. Unnamed versions are simply not approved or
persisted. Once approved, the build never re-opens the plan, including across
QA re-fix rounds — it only iterates on execution.

### Step 4 — Persist the approved plan

Immediately after approval, before anything is built, save **each approved
version separately** — never combine versions into one file or page. The
non-empty `## Approved screen plan` section is the single marker every
downstream reader keys off — the build gate, `design-engineer` and
`qa-reviewer` — so write only what the owner approved here.

Every item in the plan — each screen, page update or implementation change —
gets a checkbox: `- [ ]`. Whoever completes the work ticks it; this skill never
builds and never ticks.

**File store**, when `PLAN_STORE = file` — `plan-<feature-slug>.md`:

```
# <Feature name> (Version A)
Status: approved <date>

## Product spec        ← spec link, or the pasted/verbal brief
## Approved screen plan ← flow, IA, screens + ASCII layouts, verbatim as approved
## Design references   ← kept links + borrow notes per screen, or the Mobbin note
## Checklist           ← - [ ] one line per screen / page update / change
## QA history          ← empty; the orchestrator appends one entry per round
```

Small work uses `## Implementation plan` and `## Checklist` only. Ensure the
file is excluded via `.git/info/exclude`.

**Notion store**, when `PLAN_STORE = notion` — find or create the feature page under
`PRODUCT_SPECS_PAGE_URL`, titled `<feature name> (Version A)` with letters matching the
approved versions so titles never collide, and with the same sections as above.
For a board-driven task, set its `Product spec` column to the approved version's
page with the lowest letter — a pointer only, not "the" plan. Without a board
task, still create each page.

For a task from the local TODO, link the saved approved plan or plans in the
matching row's Solution cell. Keep its completion status. If several versions
are approved, label each link so the owner can specify which one to build.

**Reference images** — download each version's kept references to `REF_DIR`
so `design-engineer` can compare locally, since Mobbin links expire; share images reused
across versions. Layout: `refs.md`, mapping every image → Mobbin URL + borrow note;
`flows/<app>--<flow>--01.png`, `screens/screen-N-<name>/<app>--<what>.png`,
kebab-case. `refs.md` mirrors the plan's `## Design references`. Skip if Mobbin
was unavailable and write `Mobbin unavailable this run: <reason>. No references
used` instead, so later rounds don't expect a `ref/` folder.

### Step 5 — Hand off

Say where the plan was saved, then point to the next step: `implement-solution` in design mode
or the `design-engineer` agent builds it; `ux-audit` reviews it
afterwards.

---

### Boundaries

- Never write code, create a branch or touch the dev server.
- Never delegate to a subagent — approval only counts in this conversation.
- Never guess product decisions the brief leaves open — ask.
- Never write an unapproved plan into the plan store.
- References inform composition and flow — never copy scope from them.
- Never stage or commit `ref/` or the plan file, and never edit `.gitignore` to
  "fix" that; explicit staging is the guard.
- Never let a Mobbin failure block or delay planning.
- When several versions are approved, persist and report on all of them.
