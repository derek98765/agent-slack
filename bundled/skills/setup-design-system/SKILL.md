---
name: setup-design-system
description: Set up a project's design system (its design harness) from the harness template, with the owner — DESIGN.md, agent rules, tokens, components, checks and review — or fill in the parts a project is missing. Defines tokens from scratch through a short Q&A when there are none. Use when asked to set up a design system or design harness, or when ui-design finds a project has none. Needs the owner's answers and approval, so a subagent reports instead of doing it.
---

# Set up a design system

A design harness is the set of files that tell agents how a project's UI should look: rules (`DESIGN.md`,
`CLAUDE.md` / `AGENTS.md`), tokens, components, checks and review. The template is in this skill's folder at
[design-harness/template/](design-harness/template/), with its own guide in
[design-harness/template/SETUP.md](design-harness/template/SETUP.md). The template's repo README,
[design-harness/README.md](design-harness/README.md), explains the two ways to install it (in the main repo, or for
builders outside it).

**As a subagent, don't set one up yourself.** Report that the project has no design harness (or which parts are
missing) and that the owner needs to decide.

## 1. Offer the options

Tell the owner what the project has and lacks, and offer three options:

1. **Set one up now** (recommended). Copy the template into the project and follow its `SETUP.md`. If the project has
   no tokens yet, define them first (step 2).
2. **Minimal now**: from the template, just `CLAUDE.md`, `DESIGN.md` and `design-harness/tokens.md`. Add the rest
   later.
3. **Skip for now**: build with ui-design's `craft.md` defaults, but still put every value in one tokens file, so it
   can become the harness later.

When the project already has some parts (say, tokens but no `DESIGN.md`), offer to fill just the missing parts from
the template.

## 2. Define tokens from scratch

Only when the project has **no tokens yet**. Walk the owner through it. Ask a few questions at a time, and offer a
default with each one so they can just say yes.

### Ask

1. What's the product, and who is it for? Describe the feel in three words.
   Name two or three products you like the look of, and what you like about each.
2. Brand colours, if any? Light mode, dark mode, or both?
3. Font: one you have in mind, or should I suggest two or three, with a reason for each?
4. Density: airy like a marketing page, or dense like a tool?
5. Shape and depth: sharp, soft or pill corners? Flat, or raised surfaces?
6. Stack: framework, Tailwind or plain CSS, and a base library (shadcn, Radix, MUI…)?

### Propose

A small system: a neutral ramp, one brand colour (two at most), status
colours, role-named aliases, a type scale of about eight steps, a spacing
scale, three or four radii, two or three elevations, and motion timings.

Show it as a quick HTML preview page and adjust until they're happy.

### Write it

Start from the template's `design-harness/styles-and-components/tokens.css`.
Raw values go in the scale; components use only the role names (see the
template's `design-harness/tokens.md` for the naming rules). Wire the file into
the stack: import it at the root, and map it into Tailwind's `@theme` or config.

Then go back to the template's `SETUP.md`, step 2.

## Changing the template

`design-harness/` is a git submodule: the derek98765/design-harness repo. To change the template, edit it there,
commit and push in that folder, then commit the new submodule version in opstack.
