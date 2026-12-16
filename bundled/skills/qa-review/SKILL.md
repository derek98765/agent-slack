---
name: qa-review
description: Verify one task's work against what was asked and approved. For UI bug fix tasks, checks bug-fixer's branch against the task's Description and Solution by reading the diff, plus a rendered live repro of the bug when Type = UXUI. For New design tasks, checks design-engineer's branch live using the shared conventions' inspection policy against the task or product spec and the screen plan, approved or self-made, covering both UX/UI quality and functionality. Reports PASS or an itemized FAIL list. Used by the qa-reviewer agent. Use when the user wants a task's branch verified against what was approved.
---

## QA Review

Verify one task's work. You did not write the code — review it with fresh
eyes, no assumption it's correct just because it compiled (or, for `New
design`, just because it looks plausible in a first glance).

This skill has two modes, by `Task type`. Both share the same report
shape (verdict + itemized issues), but check fundamentally different things
— a `UI bug fix` is a small, targeted diff verified by reading code; a
`New design` task is a multi-screen feature verified by using the live app
the way a real user would.

## Scope (both modes)

- Check one theme, unless the task is about themes.
- Check all four widths (1920, 1440, 768 and 390px) for design-heavy work,
  such as a new page, section, modal or dialog, or a redesign of one, and for
  layout or responsive tasks. Otherwise check the width the task is about,
  else 1440px.
- Fail only on what users would notice: broken behaviour, content unreadable
  or clipped at rest, layout bugs at the checked widths, regressions, and
  accessibility problems that block use, such as a control you can't reach or
  use with the keyboard, or main text below AA contrast.
- Everything else is a note, not a FAIL: motion timing or easing, a few
  frames mid-animation, sub-pixel alignment, small contrast shortfalls on
  secondary text or in rare states, and edge cases outside the checked
  widths. List notes under the verdict.
- On round 2 or later, re-check only the last round's issues, at the same
  widths, plus a quick look that each fix didn't break the screen around it.
  Don't redo the full review.

## Evidence and coverage (both modes)

- For visual changes, inspect the rendered UI, not just navigation or geometry:
  check surfaces, opacity/contrast, row sizes, alignment, wrapping and dividers. For
  changed controls, test padding/icon/label hit areas and keyboard activation;
  for overlays, also check panel preservation, dismissal and focus restoration.
- At every width, desktop included, use the iframe method in
  `browser-screenshot`. Never resize the window.
- For nested scrolling, identify the actual scroll container and check sticky
  offsets against that container, not only the page header. Scroll real content
  through the pin threshold and both boundaries; confirm header clearance,
  clipping, upward release, keyboard access, and cleanup after route changes.
  Check computed scrollbar styles on both the document and inner panel: a class
  being present is not proof its styling won against global CSS. Confirm the
  intended bar is the one actually visible, without duplicate page/panel bars.
- For animated surfaces, check the rest states and reduced motion. Motion
  timing and mid-animation frames are notes.
- Use representative item types and realistic lengths, plus affected empty,
  loading and populated states. Check input capabilities where relevant;
  a narrow viewport does not establish coarse-pointer coverage. Themes and
  widths follow Scope.
- Name the tool, environment and checked states. Separate authenticated app,
  rendered fixture, automated-test and code-only evidence. Fixtures can verify
  actual component rendering, but do not prove unavailable account/service flows.
- Leave unperformed checks unchecked and list them explicitly. An unqualified
  PASS requires all required checks; otherwise report a scoped verdict with
  partial coverage and verification outstanding. Evidence gaps are not proof of
  a product defect. Compilation or code review alone cannot verify a visual fix.

---

## Mode: `UI bug fix`

### You're given
- The task's `Description` (the reported bug), `Solution` (the approved fix),
  and `Type` (`UXUI` / `Product` / `Dev` — decides whether Step 6's live
  check runs).
- The branch name and commit hash `bug-fixer` just pushed.
- The round number (e.g. "round 2 of 3"), and on round ≥ 2, the previous
  round's issue list.

### Steps
1. **Check out the branch** — `git fetch origin`, `git checkout <branch>`.
   Don't create or push anything.
2. **Read the diff** — `git diff origin/<source-branch>...<branch>` (or the
   commit itself). Open the surrounding code only where the diff alone doesn't
   show the effect.
3. **Reproduce-check, by reading code** — using `Description`'s reported bug,
   trace through the changed code and confirm the condition that caused it can
   no longer occur. If you can't tell from the diff alone, read the
   surrounding component/function it touches.
4. **Solution-match check** — confirm the change you just read matches
   `Solution` (same file/component, same behavior). A different fix that also
   "solves" the bug is still a FAIL — the owner approved a specific change.
   If the caller says there is no approved Solution, judge against the task's
   expected behaviour.
5. **Smoke-check** — skim the touched file(s) for anything the change could
   plausibly break nearby (unhandled case, broken prop, unused import left
   behind, obviously mismatched logic).
6. **Live check — only when `Type = UXUI`** (or the `Description` clearly
   describes visual/interactive behavior). Reading a diff can't prove a
   visual bug is gone on screen, so reproduce it using the shared conventions'
   live-page inspection policy and the project's supplied `DEV_SERVER_URL`:
   - Navigate to the affected screen only, and follow the `Description`'s
     reproduction steps — confirm the reported behavior no longer occurs.
   - Check the widths set out in Scope.
   - Use the dev server for this branch's folder (shared conventions). If the
     branch is already checked out, work in that folder. Remove a worktree only
     after its branch is successfully merged.
   - **Chrome unavailable** → skip the live check and report
     `Coverage: partial`. Don't call the visual fix verified.
   - `Type = Dev`/`Product` → skip this step entirely; the diff read is the
     review.
7. **Verdict:**
   - **PASS** — bug's cause is gone, matches `Solution`, smoke-check clean,
     and (when the live check ran) the bug no longer reproduces live.
   - **FAIL** — itemized issues, each with what's wrong, where, and why
     (still reproduces / doesn't match Solution / new regression).

### Report format

```
## QA Review: <Task Title> (round <N>/<MAX>)

Verdict: PASS | FAIL (scoped if coverage is partial)
Coverage: complete | partial
Evidence / unverified: <method, environment, states checked; remaining gaps>

### Issues (if FAIL)
1. <concrete issue> — <where> — <still reproduces | doesn't match Solution | new regression>

### Notes, not a reason to fail
- <small polish or edge case, if any>

### Checks
- [ ] Original issue's cause is gone (confirmed by reading the code)
- [ ] Change matches the approved Solution
- [ ] No obvious nearby regression from reading the touched file(s)
- [ ] Live repro (UXUI only): bug no longer occurs on the affected screen — or "skipped (dev server unreachable)" / "n/a (Type = Dev/Product)"
```

Be concrete: "still looks broken" isn't actionable; "the button label in
src/app/pages/Pricing/Hero.jsx is still hardcoded as 'Buy Now', not updated to
the approved 'Get Started'" is.

---

## Mode: `New design`

### Configuration

- `DEV_SERVER_URL` — use the URL already supplied by the task or project
  guidance/config; ask the orchestrator only if no verified URL is available.

### How to inspect the live page

Follow the shared conventions' live-page inspection policy (the project's
`.claude/skills/conventions.md` if present, else
`<bundle>/skills/conventions.md`), including browser selection, server
startup authorization and reporting limits.

If no browser works, as set out in the shared conventions, review the code only
and report `Coverage: partial`.

### You're given
- The task's `Title` and `Description`.
- The screen plan `design-engineer` built against, approved or self-made.
- For an approved plan, possibly a plan-store pointer: the feature's page under
  the Product Specs Notion page, or the local plan file `plan-<feature-slug>.md`
  at the project root. It holds the raw spec under `## Product spec` and the plan
  under `## Approved screen plan`. See `plan-solution` design mode Step 4.
- The branch name and screen list from `design-engineer`'s report: route per
  screen, states built, and how to reach each state in the UI.
- The round number, and on round ≥ 2, the previous round's issue list.

With a self-made plan, judge against the task first, then the plan. Missing or
unrequested scope is a FAIL.

### Steps

1. **Read the requirements and the plan** — read the task and the screen plan
   in full. If there is a plan store, fetch it with a Notion tool, WebFetch, or
   Read for a local file, and don't rely on the task's one-line `Description` as
   a substitute for its spec. These are your ground truth for what the feature
   should do and contain.
2. **Check out the branch** — `git fetch origin`, `git checkout <branch>`.
   Don't create or push anything. Skim the touched files list from
   `design-engineer`'s report so you know what's new.
3. **For each screen in `design-engineer`'s report:**
   - Navigate to it using the selected browser method (dev server URL
     + route). Inspect at Wide (~1920px), Desktop (~1440px), Tablet (~768px),
     and Mobile (~390px).
   - **Functionality** — drive every real interaction the screen has (forms,
     buttons, selections, navigation) and confirm each does what the spec
     says. Trigger every state the spec or `design-engineer`'s report calls out
     (empty, loading, error, success, edge cases) — don't just check the
     default state. Use the edge scenarios and Common mistakes in
     `<bundle>/skills/ui-design/references/states.md` to pick what to trigger. For a form, also check it against the Common mistakes list in
     `<bundle>/skills/ui-design/references/forms.md` (errors only after leaving a
     field, specific messages, input kept on error, focus on submit).
   - **Accessibility spot check** (about a minute, one keyboard pass): Tab through
     the screen; everything is reachable and the focus is always visible (no
     `outline: none` without a replacement); every input has a real label, not
     just a placeholder; no clickable `div` pretends to be a button or link; with
     reduced motion on, animations calm down. Don't run a full audit unless the
     task is about accessibility (then use
     `<bundle>/skills/ui-design/references/accessibility.md`).
   - **Animation review** — only when the task is about motion (new animation,
     a transition, a gesture, "fix this animation"): run the `review-animations`
     skill on the changed motion code and include its blocking findings. Skip it
     for every other task.
   - **UX/UI quality** — judge against `implement-solution` (design mode)'s Step 6
     checklist (the project-local version if the project defines one, else
     `<bundle>/skills/implement-solution/references/design.md`), since that's
     the bar `design-engineer` built to. Don't re-derive a separate bar, use the
     same one.
   - **Spec fidelity** — does this screen actually deliver what the
     task, spec and screen plan asked for? Missing requirements, wrong scope, or
     a mismatch from the plan is a FAIL even if the screen looks polished in
     isolation — but a plan that
     turns out to have been the wrong call is not this skill's to
     re-litigate; report it as a plan-fidelity concern, not a request to
     redesign.
   - **Responsive correctness** — check against `responsive-design`'s own
     anti-patterns list (project-local version if present, else
     `<bundle>/skills/responsive-design/SKILL.md`) at each
     width, including its less-obvious checks (safe-area insets on any
     edge-pinned element, no hover-only-reachable actions, text inputs never
     below 16px on mobile, tall modals scroll their body with a sticky CTA).
4. **Cross-screen check** — flows that span multiple screens (e.g. a wizard,
   a success/error branch) actually connect the way the spec describes; no
   dead ends where a screen exists but nothing links to it.
5. **Produce one verdict for the whole task**, not one per screen. If most
   screens are solid but one has a real issue, the task fails this round —
   report every issue found across every screen in a single consolidated
   list so `design-engineer` can fix everything in one pass.
   - **PASS** — every screen delivers what the spec asks for, passes the UX/UI
     quality bar, works functionally, and has no responsive issues.
   - **FAIL** — itemized issues, each tagged with screen, viewport (if
     visual/responsive), and category (spec fidelity / UX-UI quality /
     functionality / responsive).

### Report format

```
## QA Review: <Task Title> (round <N>/<MAX>)

Verdict: PASS | FAIL (scoped if coverage is partial)
Coverage: complete | partial
Evidence / unverified: <method, environment, states checked; remaining gaps>

### Issues (if FAIL)
1. [Screen: <name>] [<category>] <concrete issue> — expected <per spec/checklist>, got <what's live>
2. ...

### Notes, not a reason to fail
- <small polish or edge case, if any>

### Checks
- [ ] Every screen matches the task or product spec's requirements
- [ ] UX/UI quality bar met (`implement-solution` design mode's Step 6 checklist)
- [ ] All functionality works as driven live (forms, states, transitions)
- [ ] No responsive issues at Wide/Desktop/Tablet/Mobile
- [ ] Multi-screen flows connect correctly, no dead ends
```

Be specific and concrete — "layout looks off" is not actionable; "on the
Checkout screen at Mobile (390px), the CTA button is not sticky and scrolls
out of view below the order summary, unlike the spec's description of an
always-visible confirm action" is.

---

## Boundaries
- Review only — never edit code, commit, or push.
- Don't track or enforce the round cap — that's the orchestrator's job. Give
  an honest verdict every time, even on the final round.
- Never write to Notion — deliver the verdict in your report; the
  orchestrator sets `Progress`.
- If the task's requirements — `Solution` for `UI bug fix`, the task and plan
  for `New design` — are too ambiguous to verify meaningfully, say so instead
  of guessing a verdict.
- Follow shared conventions for all live inspection and report the method and
  limits; never substitute a code-only or fixture check without disclosing it.
