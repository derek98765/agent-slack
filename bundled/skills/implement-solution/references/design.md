# Design mode — build from a screen plan

Read after `implement-solution/SKILL.md`, which holds the shared rules, config, branch
and report rules. Step numbers below are referenced by `qa-review` and the `design-engineer`
agent — keep them stable.

Implement a new feature from a screen plan — one screen at a time — checking
each screen's code before moving on.

The plan is approved or self-made. An approved plan comes from the prompt,
the selected TODO row's Solution link, or a plan file or Notion feature page.
Read its `## Approved screen plan` or `## Implementation plan` section and
checklist. If multiple versions are linked, use the owner's selected version.
With an approved task and an empty Solution cell, make a plan within the task
scope and include it in the handoff to QA.

## Configuration

Project values come from `.claude/project.config.md` at the project root, and
`branch_source` from `.claude/fix-workflow.config.md`. If one is missing, ask
the caller before Step 1 — never guess a URL.

- `DEV_SERVER_URL` — the live dev server. If this branch's server uses another
  port, use that URL instead.
- `MAX_ITERATIONS` — fix attempts per screen before giving up. Default
  **3**. A separate cap from the orchestrator's `MAX_QA_ROUNDS`, which governs
  the review-fix loop.
- `BRANCH_SOURCE` — `branch_source` from the fix-workflow config. Default `main`.
- `REF_DIR` — `ref/<feature-slug>/`. Reference images downloaded by
  `plan-solution` in design mode at planning time, plus a `refs.md` index mapping each image →
  Mobbin URL + "what to borrow" note. May legitimately not exist when Mobbin was
  unavailable or no references were needed. Local-only — never staged or
  committed.

The design rules live in the **`ui-design`** skill. Invoke it before the first
screen, via the Skill tool if it isn't already loaded. It finds the project's
design harness — `CLAUDE.md` / `AGENTS.md`, `DESIGN.md`, token files, component
library and check scripts — and says how to use it and how to avoid generic
AI-looking UI. Where this skill says "tokens" or "component library", it means
the project's. If the project has no design harness, stop before Step 3 and
report it. Setting one up needs the owner.

---

### Step 1 — Decide this task's working branch

**Re-fix call**, where this call includes a QA issue list: skip forking — check out
the branch already reported in the earlier build call with `git checkout <branch>`.
It already exists locally and is pushed. Skip the rest of this step and go
straight to Step 3 for only the flagged screens.

If the caller names a branch, use it instead of forking.

**Fresh build with no named branch:** a new-design task is new surface area by definition, so always
fork a new branch from `BRANCH_SOURCE` — there's no named-branch case to check
here, unlike bug-fix mode:

```bash
git fetch origin
git checkout -b <feature-branch-name> origin/<BRANCH_SOURCE>
```

Branch name: short, lowercase, hyphens only, e.g. `feature-onboarding-flow`.
Never commit or push directly to `main`, `master` or a protected branch — always
work on the forked branch.

---

### Step 2 — Start or reuse the dev server

Reuse this branch's dev server, or start one for review, following Live-page
inspection in the shared conventions. Leave it running and report its URL. If it
won't start, say so and carry on.

---

For each screen in the plan, repeat Steps 3–7 below, then do Step 8 once. Design the
feature first in Step 3, then dedicate a separate pass to mobile
responsiveness in Step 4 — don't merge them; Step 4 needs Step 3's finished
desktop layout to check against.

### Step 3 — Design and implement for desktop

**Design references first.** If `REF_DIR/refs.md` exists, read it plus every
image in `screens/screen-<N>-*/` for the current screen and skim `flows/`
once, before the first screen. Do this before writing any code. Borrow
**composition** — structure, hierarchy, grouping, layout shape — never scope,
and always expressed through the project's tokens and components; never copy a
reference's colors, fonts, or exact spacing. If `REF_DIR` or this screen's
subfolder doesn't exist — Mobbin was unavailable at planning time, or the screen
was deemed commodity; check the plan's design-references block — build without
references. That's normal, not an error.

**Fallback search, at most one per screen:** only if a screen has *no*
reference and a Step 6 iteration failed on layout-taste items, you may run
one Mobbin `search_screens` query for it with a single intent, describing what the
screen does, and `limit: 5-6`. See `plan-solution` design mode Step 1's query rules.
If the call errors for any reason such as a tool error or auth/subscription lapse, skip
silently — don't retry, don't block — and note "Mobbin unavailable" in the
final review summary in Step 9.

Write the screen's code:
- Put the new page where the project keeps its pages, matching existing
  conventions. Look at how a comparable page is laid out and named.
- Read the app's routing setup, then add the route following the existing
  pattern.
- Build it following `ui-design` steps 2–4: plan the screen from the existing
  tokens and components, fill gaps in its order, and design to its craft rules.
  No hardcoded values, magic numbers or inline styles. Note any value snapped
  to the scale in the iteration log.
- A new token or component needs the owner's approval. Stop this screen and
  report the proposal in `ui-design`'s format.

This step's output is a complete desktop-width implementation of the screen.
Don't think about mobile/tablet yet — that's Step 4's job, working from what
this step produced.

### Step 4 — Check and fix mobile responsiveness

Once Step 3's desktop layout is done, invoke the **`responsive-design`**
skill on the new screen — a dedicated pass, not folded into Step 3. This
ensures mobile and tablet breakpoints are handled as part of the initial
build, not as an afterthought, but as its own checkpoint with its own
pass/fail outcome before the checklist in Step 6.

The skill's preflight will read the project's tokens and breakpoint scale on
its own — just point it at the new page component. It will:
- Step down padding, gaps, and font sizes at `md` and below
- Reshape multi-column grids to stack progressively instead of jumping straight to 1 col
- Convert any side-by-side layouts to `flex-col` on mobile
- Apply full-bleed image treatment if the screen has hero/banner images
- Ensure touch targets ≥ 44px
- Apply its other patterns as relevant to this screen : sticky panels, tall
  modals, safe-area insets, text-input font-size floor and so on. See the
  skill's own sections for the full list

Treat this step's output as done only once `responsive-design`'s own
anti-patterns list is clear for this screen — don't move to Step 6 with a known
responsive issue still outstanding.

### Step 5 — Quick browser look

Follow Quick browser look in `implement-solution/SKILL.md`.

### Step 6 — Self-critique checklist

First run `ui-design`'s checks on this screen's files: the project's check
scripts or `ui-design`'s `check-hardcoded.mjs`, the project's review
checklist, and the "Final look" and AI-slop list in `ui-design`'s
`references/craft.md`. Fix what they find. Then check the code against this
checklist. Every item you can judge from code must pass before moving to the
next screen. QA judges the rest on the live page.

#### Technical compliance
- [ ] **No hardcoded values visible** — no colors, spacing, or radii that look
      like they were written as literals rather than tokens.
- [ ] **Spacing is consistent** — gaps and padding align to the token scale; no
      elements that look cramped or unexpectedly wide/narrow.
- [ ] **Components are recognisable** — the project's components are used
      correctly and look consistent with the rest of the app.
- [ ] **No obvious broken states** — no missing images, broken flex/grid layouts,
      or components rendering outside their container.
- [ ] **Wide, 1920px** — content doesn't over-stretch; max-width constraints hold.
- [ ] **Desktop, 1440px** — layout looks intentional, not a mobile layout stretched wide.
- [ ] **Tablet, 768px** — grid stepped down, padding reduced, no awkward gutters.
- [ ] **Mobile, 390px** — single-column, touch targets ≥ 44px, no horizontal scroll,
      pills/badges on a single line, text readable without zooming.

#### Layout taste — composed, not just correct
- [ ] **Squint test** — blur your eyes at the live page; can you still tell what's
      most important, second most important, and how things group? If everything
      reads as equally weighted, hierarchy is too flat.
- [ ] **Matches the primary action** — the plan's primary action for this screen is
      visually dominant; secondary actions/content don't compete with it.
- [ ] **Spacing has rhythm, not uniformity** — related elements sit close together,
      distinct sections get more separation. Identical padding/gap everywhere is a
      sign of no hierarchy, not consistency.
- [ ] **Layout fits the content** — flex for simple rows/groups, grid for
      genuinely 2D structure such as dashboards and data-dense sections. Not every list of
      things needs to be a card grid — plain rows with dividers are often clearer.
- [ ] **No redundant containers** — not everything is wrapped in a card; cards are
      not nested inside cards.
- [ ] **Alignment is deliberate** — columns line up, elements aren't floating
      off-grid, and centering vs. left-alignment was a choice, not a default.

#### Typography taste
- [ ] **Hierarchy is instant** — heading vs. body vs. caption is distinguishable
      at a glance, using the sizes actually defined in the project's type scale
      — don't invent sizes outside it.
- [ ] **Weight and size aren't fighting each other** — don't rely on size alone
      for hierarchy if two adjacent levels are visually too close; pull weight or
      color in as well.
- [ ] **Line length is readable** — body text doesn't run edge-to-edge in wide
      containers; capped to a comfortable measure of about 65-75ch.
- [ ] **Text is readable** — adequate contrast, no overflow or truncation where it
      shouldn't be.

If a taste item fails, this is a design decision to revisit in Step 3,
not just a token-swap fix — think about *why* it reads wrong before re-implementing.
Note: if the failure points to the plan itself being wrong, not the visual
execution of it, don't silently redesign the information architecture —
surface it in the final report in Step 9 instead, since the plan was already
approved by the owner in `plan-solution` in design mode.

### Step 7 — Iterate or advance

- If all checklist items pass → move to the next screen.
- If any item fails and `iteration < MAX_ITERATIONS`:
  - Note exactly what failed and why.
  - Fix the code: go back to Step 3 for this screen, or Step 4 if it's specifically a
    responsive-only issue.
  - Increment the iteration counter and re-run the checklist in Step 6.
- If any item still fails after `MAX_ITERATIONS` attempts:
  - Note what failed and what was tried.
  - Keep the best version so far and add a `[needs-review]` flag to the commit
    message.
  - Move to the next screen — the owner will address it in review.

### Step 8 — Commit the task

Commit once all screens are done, as set out under Commits in
`implement-solution/SKILL.md`. If the plan has a checklist under `## Checklist`,
tick the finished screens — only after the commit succeeds.

---

### Step 9 — Push and surface for review

Push the commit — **unless the caller said local-only**, in which case say so in
the summary.

Present a review summary to the owner in the Claude session:

```
## Feature design complete: <Feature Name>

Branch: <feature-branch-name>

### Screens built
| # | Screen | Route | Status | Iterations |
|---|--------|-------|--------|------------|
| 1 | ...    | ...   | ✅ Built | 1 |
| 2 | ...    | ...   | ⚠️ Needs review | 3 |

### Needs-review notes
- Screen 2: <what failed and what was tried>

### Design references
<one line: "Used ref/<feature-slug>/, N images" | "None provided, plan
marked references skipped/commodity" | "Mobbin unavailable — fallback
search failed for screens X">

### To review
Visit each route above at <dev server URL> — it is left running. When you are happy,
let me know and I will mark the branch ready.
```

Do **not** merge to `main`/`master`. Do not mark anything Done. The owner
reviews the branch and decides next steps.

---

### Boundaries

- Fork from `BRANCH_SOURCE` as in Step 1, but never commit or push directly to
  `main`/`master`/protected branches, and never merge to them either, as in Step 9.
- Never run a second dev server for the same branch. See Step 2.
- Never create a new UI component or design token without the owner's
  approval. Compose from the project's existing tokens and components, and
  propose anything new in `ui-design`'s format. See Step 3.
- Never `git add -A` — stage only this task's files. See Step 8.
- Never mark anything Done — the owner reviews the branch and decides next
  steps. See Step 9.
- Never re-open the screen plan itself — scope, IA or flow — that was approved
  in `plan-solution` in design mode. If execution reveals the plan was wrong, report it;
  don't silently redesign around it.
- Borrow only composition from design references — never scope, features, or
  literal styles — colors, fonts and spacing always come from the project's tokens.
- Never stage or commit `ref/`. Step 8 stages explicit files only anyway.
- Never let a Mobbin failure block a screen — at most one fallback search per
  screen, skip silently on error, note it in the Step 9 summary.

---

### Notes

- If a screen requires a logged-in state, note it in the summary for QA.
