# Defining a design system from scratch

Use this only when a project has **no tokens yet**. For everything else (the
harness files, where they go, the setup steps), use the template at
`~/Projects/design-harness/template/` and its `SETUP.md`.

Walk the user through it. Ask a few questions at a time, and offer a default
with each one so they can just say yes.

## 1. Ask

1. What's the product, and who is it for? Describe the feel in three words.
   Name two or three products you like the look of, and what you like about each.
2. Brand colours, if any? Light mode, dark mode, or both?
3. Font: one you have in mind, or should I suggest two or three, with a reason for each?
4. Density: airy like a marketing page, or dense like a tool?
5. Shape and depth: sharp, soft or pill corners? Flat, or raised surfaces?
6. Stack: framework, Tailwind or plain CSS, and a base library (shadcn, Radix, MUI…)?

## 2. Propose

A small system: a neutral ramp, one brand colour (two at most), status
colours, role-named aliases, a type scale of about eight steps, a spacing
scale, three or four radii, two or three elevations, and motion timings.

Show it as a quick HTML preview page and adjust until they're happy.

## 3. Write it

Start from the template's `design-harness/styles-and-components/tokens.css`.
Raw values go in the scale; components use only the role names (see the
template's `design-harness/tokens.md` for the naming rules). Wire the file into
the stack: import it at the root, and map it into Tailwind's `@theme` or config.

Then go back to the template's `SETUP.md`, step 2.
