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

- How much accent per view, and which colour the one primary action is.
- Which colour marks the selected state.
- What never gets the brand colour (large fills, headings…).
- Which text colour goes on which surface.

## 4. Type rules

- Font family, and the weights in use with what each is for.
- Headings: sizes come from the type classes in tokens.md. Heading tags follow
  the page outline; the class picks the size.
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

## 7. Quick reference

- Primary action: `<component or class>`
- Card: `<component or class>`
- Page title: `<class + colour token>`
- Body text: `<class + colour token>`

## 8. Composing a page

Follow [design-harness/process.md](design-harness/process.md). Compare against
[design-harness/sample-screens/](design-harness/sample-screens/README.md).
Where this file doesn't cover something, use
[design-harness/craft.md](design-harness/craft.md). Where they disagree, this
file wins.
