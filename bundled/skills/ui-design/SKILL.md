---
name: ui-design
description: Design and build UI that follows the project's own design harness — its DESIGN.md rules, design tokens (tokens.css or similar) and component library — and avoids the generic "AI slop" look. Use whenever creating or restyling a page, screen, section or component, including targeted changes to shadows and elevation, and whenever an agent such as design-engineer builds screens. When nothing existing fits, adds the new token or component to the design system instead of hardcoding a one-off. If the project has no design harness, or is new, guides the user through setting one up.
---

# UI design

Build UI from the project's design system, not from your defaults. The project's
rules always win over this skill. Where the project says nothing, use
[references/craft.md](references/craft.md).

## 1. Find the design harness

A design harness is the set of files that tell you how this project's UI should
look. Look for each part, in this order:

| Part | Where to look |
|---|---|
| Rules | `DESIGN.md` (any case) at the root, in `docs/` or in `design-harness/`. Read all of it. Then the design rules in `CLAUDE.md` / `AGENTS.md`. |
| Tokens | The file DESIGN.md names. Otherwise `tokens*.css`, `theme.*`, `tailwind.config.*`, a Tailwind `@theme` block, CSS variables in the global stylesheet. |
| Components | The folder DESIGN.md names. Otherwise `src/components/ui/`, `components/`, a `/style-guide` page, `style-guide.html`, Storybook. |
| Checks | `checks/` or `design-harness/checks/` scripts, and any review checklist. |
| References | Sample screens and brand specs (logo, imagery, copy voice). Read these only when the task needs them. Follow DESIGN.md's "read this when…" table if it has one. |

- **Full harness found** → go to step 2.
- **Only some of it** (say, tokens but no DESIGN.md) → use what exists. After
  the task, offer to fill the gaps from the harness template (see [No harness yet](#no-harness-yet)).
- **Nothing found** → see [No harness yet](#no-harness-yet).

## 2. Plan the screen from what exists

Before writing code:

1. Write one sentence: what the screen is for and its one primary action.
2. List each part of the screen, and next to it the component and tokens it will use.
3. Mark the parts nothing covers. Those are your gaps.
4. For a new page, look at a similar shipped page or the sample screens first,
   to match density and section rhythm.

## 3. Fill gaps in this order

1. Use an existing component or token as it is.
2. Compose existing components.
3. Add a variant or prop to an existing component.
4. Create a new token or component. Only when 1–3 can't do the job.

**A new token**
- Is worth adding only if it will be reused or it carries meaning. If an
  existing token is within one step of what you want, use the existing one.
- Is named for its role (`--text-danger`, `--space-section`), not its value.
- Goes in the tokens file next to its family. Role names (aliases) point at the
  raw scale values. Components use the aliases.

**A new component**
- Lives in the component library folder, next to similar ones, with the same
  naming, file layout and props style.
- Is built only from tokens and has every state it needs: hover, focus-visible,
  active, disabled, plus loading, empty or error where they apply.
- Is added to the style guide or component index if the project has one.

**Both**
- Get a line in DESIGN.md (and the style guide) so the next person finds them.
- **Ask first.** Propose in one short message: what it is, its value or props,
  why nothing existing fits, and the file it goes in. Build it after a yes.
  As a subagent you can't get approval: stop that part and put the proposal in
  your report to the caller.

**Never**
- Hardcode a colour, size, spacing, radius, shadow or font in page code.
- Put token values in an inline `style`, or use arbitrary Tailwind values
  (`bg-[#3b82f6]`, `p-[13px]`).
- Write a local copy of a component the library already has.
- Use a spacing or type value that isn't on the project's scale. Snap it to
  the nearest step (round down) and note it.

## 4. Design it

Read [references/craft.md](references/craft.md) before your first screen in a
session. In short: start from real content, give the screen one clear primary
action, let spacing show grouping, use colour only when it has a job, and avoid
the AI-slop list.

## 5. Check before you call it done

1. Run the project's check scripts on the files you changed, and fix what they
   report. If it has none, run
   `node <bundle>/skills/ui-design/scripts/check-hardcoded.mjs <changed files> --tokens <tokens file>`.
2. Walk the project's review checklist, then the "Final look" in craft.md.
3. Look at the rendered page at desktop and at 390px wide, using the Claude for
   Chrome extension (shared conventions, `<bundle>/skills/conventions.md` →
   Live-page inspection). If your workflow already has a live check (for example
   `implement-solution` design mode), that check covers this step.
4. In your report, list: new tokens and components (with file paths), values
   you snapped to the scale, and anything that needs the owner's decision.

## No harness yet

Don't make up a palette inside page code. Tell the user the project has no
design harness, and offer three options:

1. **Set one up now** (recommended). Copy the template at
   `~/Projects/design-harness/template/` into the project and follow its
   `SETUP.md`. If the project has no tokens yet, define them first with
   [references/harness-setup.md](references/harness-setup.md).
2. **Minimal now**: from the template, just `CLAUDE.md`, `DESIGN.md` and
   `design-harness/tokens.md`. Add the rest later.
3. **Skip for now**: build with craft.md's defaults, but still put every value
   in one tokens file, so it can become the harness later.

As a subagent, don't set one up yourself. Report that the project has no design
harness and that the owner needs to decide.
