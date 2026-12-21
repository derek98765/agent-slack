# Layout

How pages are framed and how space is used. Section-level layouts are in
[patterns/](patterns/README.md); this file is the frame around them.

## Page types

| Type | Frame | Density |
|---|---|---|
| Marketing / landing | Full-width sections stacked down the page | Airy: big type, one idea per section |
| Product / app | Nav + optional side rail + content column | Denser: smaller type, lists and tables |
| Modal / sheet | Centred card on desktop, bottom sheet on phones | One task |

Pick one per page. Don't mix marketing sections into an app page.

## Widths

| What | Value |
|---|---|
| Page content max width | `<e.g. 1200px>` |
| Side gutters (mobile → desktop) | `<e.g. 20 / 40 / 60 / 120>` |
| Reading text max width | 60–75 characters (`max-w-prose`) |
| Headline max width | `<e.g. 16–20ch>` |

## Vertical spacing

Spacing shows grouping. Use **three levels**, and keep each level the same
across the page:

| Level | Between | Value |
|---|---|---|
| Inside a group | label and field, title and body | `<e.g. 8–12>` |
| Between groups | blocks inside a section | `<e.g. 24–36>` |
| Between sections | one section and the next | `<e.g. 60–120>` |

## Alignment

- Left-align by default. Centre only short, single-focus blocks (hero, empty state, closing call to action).
- Keep shared left edges. Everything in a section starts on the same line.
- Grids: 12 columns on desktop, 4 on mobile. Two-column splits are 1:1 or 5:7.

## Breakpoints

| Name | Width | What changes |
|---|---|---|
| Mobile | ≤767px | One column. Button rows stack. Inputs 16px. |
| Tablet | 768–1023px | Grids open to 2 columns. |
| Desktop | ≥1024px | Splits sit side by side. |

Always check 390px.
