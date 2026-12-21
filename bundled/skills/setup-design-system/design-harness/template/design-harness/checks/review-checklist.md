# Review checklist

The scripts catch wrong values. This list catches wrong judgement. Walk it
before calling a page done. Replace the examples with this system's own rules.

## 1. Ground and surfaces
- [ ] The page uses the system's ground (`--bg-page`). Sections don't alternate
      backgrounds unless DESIGN.md says so.
- [ ] Cards only where grouping needs one. No cards inside cards.

## 2. Colour
- [ ] One primary action per view.
- [ ] Accent colour only on actions, selection or status. Not on large fills or headings.
- [ ] Selected state uses the system's selection colour.
- [ ] Text contrast is at least 4.5:1.

## 3. Type
- [ ] Every size comes from the type scale. Headings vs body is clear at a glance.
- [ ] No all-caps headlines. Sentence case on buttons.
- [ ] Prose is capped to a readable width.

## 4. Components
- [ ] Every control comes from the component library. Anything new was added
      to the library and to DESIGN.md.
- [ ] Hover, focus-visible, disabled, loading, empty and error states are all there.

## 5. Copy
- [ ] Real content. No lorem, invented stats or fake testimonials.
- [ ] Buttons say what happens.

## 6. Mobile (390px)
- [ ] No horizontal scroll. Button labels stay on one line.
- [ ] Side-by-side buttons stack. Touch targets ≥44px. Inputs ≥16px.

## 7. Last look
- [ ] Put it next to the style guide and a shipped page. Same family?
- [ ] Nothing from the AI-slop list in [craft.md](../craft.md).
