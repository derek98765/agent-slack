# Swiss Layout Lock

This file holds the hard constraints for the Swiss theme. Its purpose is not to add inspiration but to stop generated decks from "looking Swiss while having already drifted away from the original template".

## Golden Source

Original reference file:

`/Users/guohao/Documents/op7418的仓库/项目/Thin-Harness-Fat-Skills/ppt/index.html`

When generating a Swiss-theme deck, unless the user explicitly asks for an experimental layout, you may only choose from the 22 registered layouts below. A new cover/closing slide may use the IKB ASCII versions provided in the skill, but content slides must come from these 22 layouts.

## Hard rules before generating

1. Every content slide must first pick a registered layout and write `data-layout="Sxx"` on its `<section>`.
2. Do not improvise content structures like `P23/P24` that do not appear in the original 22-slide layouts. When you need an image, prefer `S22 Image Hero`; for several images, adapt the original grid skeleton of `S15/S16` into image cells; do not invent a new evidence wall. The only registered interactive extension is `S08 + Swiss Map Component`; see `references/swiss-map-component.md`.
3. The top headline (in a Chinese deck, the Chinese headline) is left-aligned by default and sits close to the top-left content axis. Apart from original statement/split layouts such as `S03/S09/S10`, do not put the headline at the horizontal centre of the slide.
4. SVG may only handle geometric lines, circles, arrows and paths. Do not write visible text in SVG; put every text label in HTML, in a grid, card or caption.
5. Image slots and image generation ratios must be bound together. Settle the layout and slot first, then generate the image.

## Registered layouts

| ID | Original slide | Name | Skeleton that must be kept | Image rules |
|---|---:|---|---|---|
| S01 | 01 | Index Cover | Three `cover-row` rows, large number on the left, headline on the right | None |
| S02 | 02 | Vertical Timeline + KPI | Left-aligned headline at the top, `.timeline-v` in the middle, `.kpi-row-4` at the bottom | None |
| S03 | 03 | Split Statement | `.slide.split` two half-screens, giant text on the left, explanation on grey on the right | None |
| S04 | 04 | Six Cells | Left-aligned headline at the top, six `.sub-grid-3-2` cards below | Card contents may be swapped for small icons; no large images |
| S05 | 05 | Three Layers | Left-aligned headline at the top, three large `.stack-row` blocks below | None |
| S06 | 06 | KPI Tower | Headline on the left + note on the right, KPI towers of unequal height below | None |
| S07 | 07 | Horizontal Bar | Left-aligned headline, horizontal bar chart | None |
| S08 | 08 | Duo Compare | `.duo-compare` two columns + centre rule | None; place/route content may use `S08 + Swiss Map Component` to replace the right-hand slot |
| S09 | 09 | Dot Matrix Statement | Large statement + dot-matrix decoration | None |
| S10 | 10 | Split Closing | `.slide.split` giant text on the left, list on the right | None |
| S11 | 11 | Horizontal Timeline | The original `grid-template-columns:auto 1fr` header + `.timeline-h` | None |
| S12 | 12 | Manifesto + Ink Banner | Large-text statement + full-width ink banner at the bottom | None |
| S13 | 13 | Three Forces | Ink hero block on the left + 3 cards on the right | None |
| S14 | 14 | Loop Form | 4-step list on the left + geometric loop on the right | No text in SVG; move labels to HTML |
| S15 | 15 | Matrix + Hero Stat | Left-aligned headline at the top, 6×2 matrix in the middle, giant number at the bottom | Several images may adapt the matrix cells; one group uses `21:9` throughout |
| S16 | 16 | Multi-card Brief | Left-aligned headline at the top, 3×2 mini-cards below | Several images may adapt the card contents; one group uses `21:9` throughout |
| S17 | 17 | System Diagram | Small heading top-left + paragraph on the right, geometric system diagram in the middle, three explanation columns at the bottom | No text in SVG; move labels to HTML |
| S18 | 18 | Why Now | Three-column progression + giant numbers at the bottom | None |
| S19 | 19 | Four Cards | Blue line at the top + four equal columns | None |
| S20 | 20 | Stacked KPI Ledger | Vertical, ledger-style giant numbers | None |
| S21 | 21 | Tech Spec Sheet | Headline + three KPIs + vertical-line matrix bottom-right | None |
| S22 | 22 | Image Hero | Full-width image at the top + white headline block top-left + three-column KPI below | Generate the hero image at `21:9`; keep the key subject in the central safe area |

## Registered extension components

### S08 + Swiss Map Component

- Use for: geography, history, city routes, store/campus/event locations, relationships between where people lived.
- Layout identity: still `data-layout="S08"`, not a new content slide.
- Slide structure: left-aligned headline at the top + relationship/explanation cards on the left + MapLibre map card on the right.
- Marker structure: dot + connecting line + HTML card; SVG only draws the fallback relationship lines and holds no text.
- Interactive controls: the top-right corner must have `+` / `-` / `DRAG`; scroll-wheel zoom and dragging are disabled by default so they do not trigger slide paging.
- For the detailed code and data contract see `references/swiss-map-component.md`.

## Image slot rules

### S22 · Hero Strip

- Generation ratio: `21:9`
- Image purpose: real-life photos, product scenes, UI scene images.
- The generation prompt must include: `21:9 ultra-wide strip`, `subject centered in the safe middle area`, `no title, no footer, no page chrome, no logo, no border`.
- The HTML container must use the original S22 full-width top-image skeleton; do not turn it into an ordinary centred large image.
- Photos use `object-fit:cover;object-position:center 35%`. For portraits or meeting scenes, do not use `top center`.
- If an infographic/UI screenshot goes in S22, it must be regenerated close to `21:9`, and use `object-fit:contain` or make sure the core content sits in the central 70% safe area.

### S15/S16 · Multi Image Grid

- Generation ratio: all `21:9` or all `16:10`; do not mix.
- Images in the same group must share the same height, width and container background.
- Image cells must snap to the original card grid; do not let the images decide their own width and height.
- If the images were regenerated for the slot as `s15-grid-21x9` / `s16-brief-21x9`, the container must use `.frame-img.r-21x9` to fill the slot; do not also add `.fit-contain`, and do not shrink a wide image into a short slot such as a fixed `height:18vh`.
- `.fit-contain` is only for user screenshots that must keep their original ratio, or for text-dense images; once you decide to regenerate an image, regenerate it at the slot's ratio and fill the slot.
- If the original screenshots' ratios cannot be controlled, first do a programmatic ratio fit following `references/screenshot-framing.md`; only for long screenshots, very narrow screenshots or information that needs restructuring should you use GPT-M 2.0 to regenerate a "screenshot redesign".

## Forbidden list

- Never use `text-align:center` on the top headline (in a Chinese deck, the top Chinese headline).
- Never put the top headline in the right-hand 7.8fr column, which makes it look centred.
- Never use unregistered content slides: for example an improvised `Swiss Image Split`, `Evidence Grid`, or a self-drawn three-circle slide.
- Never wrap a white-background infographic in a grey-background image container.
- Never use `<text>` in SVG as a visible label.
- Never use `object-position:top center` as the default for photos.
