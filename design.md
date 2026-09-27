# Design

How the app's UI is built and the rules to follow when you add or change it. Read this before designing or changing
any UI. If something you need isn't covered here, add it here in the same change.

## How styling works

- **Tailwind is for layout only**: flex, grid, gap, padding, margin, width, overflow, position.
- **Looks come from our own CSS classes** in `web/src/theme.css` (app-wide pieces) and `web/src/index.css` (page
  pieces and the `@theme` type scale).
- **Every colour, radius and shadow is a token** on `:root` in `theme.css`.
- No shadcn or any other component library.

## Rules

1. **No raw colours.** Use a token (`var(--ink-muted)`, `text-[--ink-muted]`). Need a new colour? Add a token here
   and in `:root` first.
2. **No inline styles for looks.** `style={{…}}` is only for values known at run time (an agent's colour, a width
   from a drag, a progress %).
3. **Reuse before you add.** Use an existing class or add a variant to it (`.pill.success`) before writing a new
   class. A class used by two screens goes in `theme.css` as a shared piece.
4. **Sizes only from the type scale** below. No `text-[Npx]`.
5. **Focus ring on everything clickable**: `:focus-visible { outline:2px solid var(--accent); outline-offset:1px }`
   (white on the purple frame).
6. **No yellow or amber for normal UI.** Amber (`--warn`) is only for "this needs you now" (an approval waiting,
   cost near its cap). Questions, tips and hints use neutral or blue.
7. **Icons only from `Icon.tsx`.** Line style, 24px grid, 2px stroke; `filled` for the selected state. Provider
   logos are images (`ProviderLogo.tsx`), not icons.

## Tokens

The purple frame (rail, sidebar, top bar) keeps its own `--sb-*`, `--top-*` and `--rail-*` tokens.

### Colours

| Token | Value | Use |
| --- | --- | --- |
| `--ink` | #1D1C1D | Main text |
| `--ink-muted` | #616061 | Secondary text, labels, icons |
| `--ink-faint` | #A0A0A0 | Placeholders, disabled text |
| `--line` | #DDDDDD | Borders of cards, panels, dividers |
| `--line-strong` | #BBBABB | Borders of inputs and buttons, hover border of plain cards |
| `--line-soft` | #EDEDED | Row separators inside a list (replaces #EDEDED, #EEEDEE, #EDEBED, #EFEFEF, #F0EFF0) |
| `--surface` | #FFFFFF | Page, card, modal background |
| `--surface-muted` | #F8F8F8 | Hovered row, side panels, code (replaces #F8F7F8, #FAFAFA, #FAFAFB, #F9F9F9) |
| `--surface-sunk` | #F1EFF1 | Avatar placeholder, tags, the `+` button (today `--bubble-bg`) |
| `--accent` | #1264A3 | Links, picked state, focus ring, tabs |
| `--accent-hover` | #0B4C8C | Hovered accent |
| `--accent-soft` | #EEF3FF | Picked card background, selected row, mention (replaces #F2F7FC, #E8F1F8, #E8F0F8, #E8F5FA) |
| `--info-soft` | #F5F9FD | Tip and hint boxes (border `--info-line` #D5E5F6) |
| `--success` | #007A5A | Primary button, done, progress |
| `--success-soft` | #E8F5EE | "Added", "new" pills (text `--success-ink` #1D7A4E) |
| `--danger` | #E01E5A | Delete, errors, unread badges |
| `--danger-soft` | #FDEEF3 | Error boxes (text `--danger-ink` #A3123F) |
| `--warn` | #E8912D | Approval waiting, cost near cap only |
| `--warn-soft` | #FFF8EE | Background for the above |
| `--highlight` | #FFF9E0 | A message opened from a link, briefly |

The task board's status colours (`--status-backlog`, `-in-progress`, `-review`, `-done`) and the diff colours
(`--diff-add`, `--diff-del`) are their own small sets; they are data, not UI chrome.

### Radius

| Token | Value | Use |
| --- | --- | --- |
| `--r-sm` | 4px | Buttons, inputs, tags, inline code |
| `--r-md` | 8px | Cards, menus, rows in menus and lists, popovers |
| `--r-lg` | 12px | Modals, big cards, question card |
| `--r-pill` | 999px | Pills, badges, round buttons |

Today's 2/3/5px become `--r-sm`; 6/9/10px become `--r-md`; 14px becomes `--r-lg`.

### Shadow

| Token | Use |
| --- | --- |
| `--shadow-card` | `0 2px 8px rgba(0,0,0,.06)`: a card on hover |
| `--shadow-pop` | `0 8px 24px rgba(0,0,0,.18)`: menus, popovers, banners, toasts |
| `--shadow-modal` | `0 25px 50px -12px rgba(0,0,0,.25)`: modals and the file panel |
| `--ring` | `0 0 0 1px var(--accent)`: a focused input or a picked card (next to its accent border) |

## Type

Lato. Body text is 16px (`text-base`).

| Tailwind | Size | Use |
| --- | --- | --- |
| `text-title` | 25px | Page and modal titles |
| `text-heading` | 18px | Section headings on a page |
| `text-lead` | 17px | Card titles that lead a block (question title), task title |
| `text-sm` | 15px | Names, form fields, menu items, list rows |
| `text-ui` | 14px | Buttons, tabs, secondary rows, tool calls |
| `text-xs` | 13px | Hints, times, descriptions under a name |
| `text-2xs` | 12px | Pills, badges, small labels |

Off-scale sizes move to the nearest step (23 and 27 → 25; 19, 21, 22 → 18; 16 in small UI → 15).

Weights: **400** for text, **700** for labels, buttons and emphasis, **900** for names and titles. No 500, 600 or 800.

## Shared pieces

| Piece | Where | Notes |
| --- | --- | --- |
| Buttons | `.btn`, `.btn.primary`, `.btn.danger`, `.btn.small`, `.btn.ghost` | `.ghost` has no border; for toolbars |
| Icon buttons | `.icon-btn`, `.more-btn` | `.more-btn` is the `⋯` that shows on hover |
| Text link button | `.link-btn` | |
| Inputs | `.field`, `.field.mono`, `.search-field`, `.seg` | `.seg` is the segmented switch |
| Tabs | `.tab` | |
| Pill | `.pill` + `accent` / `success` / `danger` / `dark` / `square` | Replaces `.chip`, `.status-pill`, `.prio-badge`, `.ask-state`, `.qc-state`, `.imp-pill`, `.pack-tag`, `.tpl-model`, `.imp-chip`, `.qc-rec` |
| Card | `.card`, `.card.pickable` | Hover blue, `[aria-checked="true"]` / `[data-picked="true"]` picked. Page classes add only size and inside layout |
| Hint | `.hint-box` | A light blue box with a message (tips, "how this works") |
| Empty | `.empty` | A dashed box for "nothing here yet" with a title, text and a button |
| Banner | `.notify-banner` | Top of the screen, `.warn` only for things that need you |
| Modal | `<Modal>` in `components/Modal.tsx` | Backdrop, box, title row with close, Esc and backdrop click close, focus stays inside |
| Menus | `menu.tsx` (`.ctx-menu`) | Right-click and `⋯` menus. Small popovers use `.pop` |
| Chat | `.msg-row`, `.tool-row`, `.approval-card`, `.qc` (questions), `.live-bubble`, `.queue-strip`, `.file-card` | |
| Avatars | `Avatar.tsx`, `ProviderLogo.tsx` | |
| Icons | `Icon.tsx` | |

(`.hint` is already the small grey text under a form field, so the box is `.hint-box`.)

## States

| State | Looks like |
| --- | --- |
| Hover | Row: `--surface-muted` background. Card: `--accent` border + `--shadow-card`. Icon button: `--surface-muted` + `--ink` |
| Focus | 2px `--accent` outline, 1px offset (inputs: `--accent` border + `--ring`) |
| Picked | `--accent` border + `--ring` + `--accent-soft` background |
| Disabled | 50% opacity, default cursor; no hover change |
| Loading | A grey shimmer block the size of the value, or "…"; never a layout jump when it loads |
| Done | Green (`--success`) mark or pill; done text goes `--ink-muted` |

## Layout

- Page content: `max-width:1180px`, 32px side padding (16px under 640px). Reading pages (Welcome) 920px.
- Modals: 480px (small), 640px (form), 860px (with side tabs), 1120px (wide); never wider than the window minus 32px.
  The box has 20–24px padding; the footer with the buttons sticks to the bottom.
- Only the list that overflows scrolls. Headers, toolbars and footers stay put.
- Everything works at 1024px wide. Check 1600px too.
- Spacing steps: 4, 6, 8, 10, 12, 16, 20, 24, 32px.

## Checking a UI change

1. `npx tsc` and the web tests pass (`web/test/design.test.ts` fails on a raw hex colour or `text-[Npx]`).
2. Screenshot the screens you touched at 1024px and 1600px, before and after.
3. Use it with the keyboard only: Tab reaches everything, the focus ring shows, Esc closes.
4. If you added a token, class or variant, add it to this file.
