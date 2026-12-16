# Set up the design harness

Follow this when the `<placeholders>` in CLAUDE.md aren't filled in yet. Work
with the project owner: propose each piece, and write it after they agree.
Offer a default with every question.

## 1. Find what exists

```bash
node design-harness/setup/scan-project.mjs . --write
```

This writes `design-harness/project-map.md`: the token files, component
folders, style guide, fonts and UI libraries it found. Show it to the owner and
ask the four questions at its end. Correct the map with their answers.

- **Tokens and components found:** the harness points at them. Don't copy or
  rename them.
- **No tokens yet:** define them with the owner first (the `setup-design-system`
  skill's step 2 has the steps), starting from
  `design-harness/styles-and-components/tokens.css`.

## 2. Fill in the files

In this order. Each one is useful on its own.

| # | File | From |
|---|---|---|
| 1 | `CLAUDE.md` paths and rules (copy to `AGENTS.md`) | project-map.md, and the owner: "what goes wrong most often?" |
| 2 | `DESIGN.md`, including §7's exact recipes | The tokens file, the style guide, shipped pages |
| 2b | The settings at the top of `design-harness/checks/check-brand.mjs` | DESIGN.md's colour, type and don't rules: the accent class, the primary action, CSS pairs, deprecated tokens |
| 3 | `design-harness/tokens.md` | The tokens file. Every role an agent needs, plus the ladders |
| 4 | `design-harness/components.md` | The component folder: each component's job and when not to use it |
| 5 | `design-harness/layout.md` | Shipped pages: widths, gutters, section spacing |
| 6 | `design-harness/intent.md` | Fill in the ladders' real names; keep the rules |
| 7 | `design-harness/sample-screens/` | 3–8 shipped pages at 1440px and 390px, with notes |
| 8 | `design-harness/patterns/` | One pattern per distinct section on those pages. **A designer reviews them.** |
| 9 | `design-harness/spec/voice-and-copy.md` | Shipped copy |

Delete any template text you didn't fill in. Never leave a placeholder an
agent could follow.

## 3. Check it

```bash
node design-harness/checks/check-doc-refs.mjs CLAUDE.md DESIGN.md design-harness --css <tokens file>
```

Every token and class the docs name must exist. Then build one real page with
[design-harness/process.md](design-harness/process.md) and fix whatever the
harness got wrong.
