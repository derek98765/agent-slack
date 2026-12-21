# <Product> design system

> <One line: the look in a few words. Example: "Cool near-white ground, frosted
> glass cards, lit gradient buttons, extrabold Manrope. Light mode only.">

**Read this before any UI work.** It says what the system is and the rules.
The lookups live in separate files:

| For | See |
|---|---|
| Which token to use | [design-harness/tokens.md](design-harness/tokens.md) |
| Which component to use | [design-harness/components.md](design-harness/components.md) |
| Page frame, widths, spacing levels | [design-harness/layout.md](design-harness/layout.md) |
| Section layouts | [design-harness/patterns/](design-harness/patterns/README.md) |

Tokens: `<path/to/tokens file>`. Components: `<path/to/components/>`. Style guide: `<route or file>`.

## 1. What it should feel like

- **Product:** <what it is, in one sentence>.
- **Audience:** <who first, who second>.
- **Feel:** <three words>.
- **Recognisable by:** 4–6 bullets. What would someone notice first?

## 2. Principles

3–6 ideas the system is built on, each one sentence plus what it means in
practice. Example: "Type does the work, not boxes: headlines are big and
extrabold; sections are separated by space, not borders or cards."

## 3. Colour rules

- The accent budget, as a number: e.g. "at most one primary action and one
  highlighted phrase per view". Say which colour the one primary action is.
- Which colour marks the selected state.
- What never gets the brand colour (large fills, headings…).
- Which text colour goes on which surface.

## 4. Type rules

- Font family, and the weights in use with what each is for.
- The hierarchy, with exact values, so an agent never has to guess one:

| Class | Size (desktop → tablet → mobile) | Weight | Line height | Tracking | Use |
|---|---|---|---|---|---|
| `text-display` | <56 → 48 → 40> | <800> | <59 → 51 → 42px> | <−0.28px> | Hero headlines |
| `text-h1` | | | | | Page headlines |
| `text-h2` | | | | | Section headlines |
| … | | | | | |
| `text-body-md` | | | | 0 | Default UI copy |
| `text-label` | | | | <+0.06em, uppercase> | Eyebrows and labels |

  Say which values are built into the class and which the call site sets.
- Headings: heading tags follow the page outline; the class picks the size.
- Sentence case. No all-caps headlines. <Eyebrow rule if there is one.>
- Body text width and colour.

## 5. Shape, depth and motion

- Corners: which radius for what (the ladder is in tokens.md).
- Depth: which elevation for resting, hover, selected; what never gets a shadow.
- Motion: durations, easing, what animates. Respect `prefers-reduced-motion`.

## 6. Do and don't

### Do
-

### Don't
-

## 7. Agent prompt guide

Exact recipes, so agents copy combinations instead of assembling them. Each line
names the real component or classes and every token it uses.

### Quick reference

- Page ground: `<wrapper class or background token>`
- Primary action: `<component + variant>`. One per view.
- Other actions: `<component + variant>`
- Card: `<component or class + surface token + radius + elevation>`
- Page title: `<type class + weight + colour token>`
- Section headline: `<type class + weight + colour token>`
- Eyebrow: `<type class + colour token>`
- Body: `<type class + colour token + max width>`
- Link: `<class + colour token>`
- Highlighted phrase in a headline, if the brand has one: `<how, and in which colour>`

### Iteration

1. Set the ground and the type before any decoration.
2. Add the one primary action; everything else is secondary.
3. Check every colour, size and spacing value against the tokens.
4. Run the checks listed in CLAUDE.md, including `check-brand`.
5. Look at it at 390px.

## 8. Composing a page

Follow [design-harness/process.md](design-harness/process.md). Compare against
[design-harness/sample-screens/](design-harness/sample-screens/README.md).
Where this file doesn't cover something, use
[design-harness/craft.md](design-harness/craft.md). Where they disagree, this
file wins.
