# Design harness template

A design harness lets people who aren't designers, and their AI agents, build
UI that looks like the design team made it.

A design system gives you the parts: tokens and components. On its own it
doesn't make good pages. Agents with full access to a component library still
produce pages that are correct but plain. A harness adds what a codebase
doesn't contain:

| Layer | What it adds | Files |
|---|---|---|
| Rules | What the system is, and the rules that break most often | `DESIGN.md`, `CLAUDE.md` / `AGENTS.md`, `spec/` |
| Judgment | How the design team composes pages: section patterns with real sizes, annotated shipped pages | `patterns/`, `sample-screens/` |
| Process | Plan, build, then look: brief, copy, section plan, build, screenshots | `process.md` |
| Quality gate | Scripts for wrong values, and an independent review of the rendered page | `checks/`, `review/` |
| Materials | Tokens, components, starter, brand assets (only for pages built outside the main repo) | `styles-and-components/`, `assets/` |

## Two ways to install it

Most products have both kinds of builders, so most projects use both:

1. **In the main repo** (teammates with codebase access). Add `DESIGN.md`,
   `CLAUDE.md` / `AGENTS.md`, `.claude/agents/` and `design-harness/` to the
   repo, **without** `styles-and-components/`. The rules point at the repo's own
   tokens and components.
2. **Standalone** (landing pages built outside the main repo). A separate
   harness repo with everything, including copies of the tokens and components
   in `styles-and-components/`, synced from the main repo.

## Set one up

Copy [template/](template/) and fill it in, in this order. Each step is useful
on its own, so stop wherever time runs out.

1. **DESIGN.md.** Fill in every section from the real product. If the project
   has no tokens yet, define them first (see the `ui-design` skill's
   `references/harness-setup.md`).
2. **CLAUDE.md.** Fill in the paths and the 5–10 rules that break most often.
   Copy it to `AGENTS.md`.
3. **Sample screens.** Capture 3–8 of the best shipped pages at 1440px and
   390px, and write the notes for each (see `sample-screens/README.md`).
4. **Patterns.** Draft one pattern per distinct section on those pages, from
   the code and screenshots. **A designer reviews them.** This is the step that
   moves quality most.
5. **Voice and copy.** Fill in `spec/voice-and-copy.md` from shipped copy. Add
   other brand specs (logo, imagery) if the brand has them.
6. **Checks.** Run each script once against a shipped page to confirm it
   passes. Add a project check only for a mistake that keeps happening.
7. **Standalone only:** copy the tokens, components and assets into
   `styles-and-components/` and `assets/`, and fill in `starter.html`.
8. **Test it.** Build one real page with it, following `process.md`. Fix
   whatever the harness got wrong.

## Keep it true

- After every change to the main repo's design system, sync and run
  `check-doc-refs.mjs` (see `styles-and-components/README.md`).
- When a name no longer exists, delete it from the docs. Don't tell agents to ignore it.
- When the review keeps flagging the same thing, add a rule or a pattern.
