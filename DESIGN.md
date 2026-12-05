# Design

How the app's UI is built and the rules to follow when you add or change it. Read this before designing or changing
any UI. If something you need isn't covered here, add it here in the same change.

## How styling works

- **Tailwind is for layout**: flex, grid, gap, padding, margin, width, overflow, position. Its colour, radius and
  size utilities only come from our tokens (`text-ink-muted`, `bg-surface-muted`, `border-line`, `rounded-md`,
  `text-ui`), set up in the `@theme` blocks of `index.css`.
- **Looks come from our own CSS classes** in `web/src/theme.css` (app-wide pieces) and `web/src/index.css` (page
  pieces and the `@theme` type scale).
- **Every colour, radius and shadow is a token** at the top of `theme.css`: the Slack theme on `:root, [data-theme]`, and a
  block per other theme with only what differs (see Themes).
- No shadcn or any other component library. The one UI dependency is `motion` (motion/react), for animation only.

## Rules

1. **No raw colours.** Use a token: `var(--ink-muted)` in CSS, `text-ink-muted` in a class list. Need a new colour? Add a token here
   and in `theme.css` first, with a value for every theme it needs one in (see Themes).
2. **No inline styles for looks.** `style={{…}}` is only for values known at run time (an agent's colour, a width
   from a drag, a progress %).
3. **Reuse before you add.** Use an existing class or add a variant to it (`.pill.success`) before writing a new
   class. A class used by two screens goes in `theme.css` as a shared piece.
4. **Sizes only from the type scale** below. No `text-[Npx]`.
5. **Focus ring on everything clickable**: `:focus-visible { outline:2px solid var(--accent); outline-offset:1px }`
   (on the frame, `.on-frame` makes it `--sb-ring`).
6. **No yellow or amber for normal UI.** Amber (`--warn`) is only for "this needs you now" (an approval waiting,
   cost near its cap). Questions, tips and hints use neutral or blue.
7. **Tooltips only with `data-tip`**, never the browser's own `title`. Every icon button has one, and an `aria-label`
   (see Tooltip).
8. **Icons only from `Icon.tsx`.** Line style, 24px grid, 2px stroke; `filled` for the selected state. Provider
   logos are images (`ProviderLogo.tsx`), not icons.
9. **Making an agent, channel or project is "Create"** in every label, title and hint: "Create agent", never "Add
   agent" or "New agent". "Add" is for putting something that exists somewhere: "Add agents" to a channel's members.

## Tokens

The frame (rail, sidebar, top bar) keeps its own `--sb-*`, `--top-*` and `--rail-*` tokens. The values in the tables
below are the Slack theme's.

### Themes

Account settings → Appearance has seven. `web/src/theme.ts` lists them and saves the pick in this browser
(`localStorage` `theme`); a script in `index.html` sets `data-theme` on `<html>` before the first paint. Nothing saved,
or a value we don't know, is Slack.

| Theme | Looks like | What its block overrides |
| --- | --- | --- |
| Slack (default) | Purple frame, white chat | Nothing: it is the `:root, [data-theme]` block |
| `light` | Like Codex: light grey frame, black text, white chat; hover and picked rows are neutral greys | The frame tokens; the neutral and purple grey steps (no purple tint); `--accent-soft`, `--accent-line`, `--accent-bright` and `--info-soft` as greys; the picked row (`--item-*`); flat `--grad-picked` / `--grad-surface`; neutral shadows; a darker `--ink-faint`, `--danger`, `--warn`, `--green`, `--female` and three `--code-*` colours for contrast |
| `dark` | Dark grey frame with a fine grain (`--grain`, an inline SVG noise tile under `--app-grad` and `--sb-grad`), charcoal-black chat | `color-scheme`; the frame tokens; the grey steps turned around (`--gray-0` is the darkest); `--surface-raised`; every colour family (light text colours, dark soft fills); `--danger-fill`; `--portrait-*`; all `--code-*`; black shadows with a hairline |

| `midnight` | Navy frame, charcoal chat with a blue cast, ivory text, one soft gold. Dark | As `dark`, plus the accent and `--grad-primary` in gold with dark text on it (`--primary-ink`); navy `--grad-item`; an orange `--warn` and `--yellow`, so "needs you" never reads as the gold |
| `sky` | Pale sky frame, pure white chat, cool greys, one clear blue. Light | As `light`, plus a blue accent, primary button and picked row; a white search box and rail icon box; blue shadows |
| `forest` | Deep green frame, cream paper instead of white, terracotta. Light chat | The frame; every grey step in cream (`--gray-0` isn't white, so `--white` is set); a terracotta accent and picked row with a green primary button; a golden `--warn` and a crimson `--danger`, one on each side of the terracotta |
| `sunset` | Mauve fading to coral and peach, with dark plum text on it; white chat with a warm blush. Light | The frame; blush greys; a berry accent; a coral-to-peach primary button with plum text (`--primary-ink`); a true red `--danger` and a golden `--warn`, away from the berry and the coral |

Purple is the accent (links, focus ring, picked border) and teal the primary button in Slack, light and dark. The other
four have their own. Whether a theme is dark or light is its `color-scheme` and its tokens, never a list of names.

Tokens that exist so a theme can differ:

| Token | Use |
| --- | --- |
| `--frame` | Three numbers: light on a dark frame, dark on a light one (white in Slack and dark, black in light, plum in sunset). Anything see-through on the frame is mixed from it: `rgb(var(--frame) / .2)` |
| `--sb-text-strong` | Strong text, icons and focus rings on the frame (not `--white`) |
| `--rail-hover`, `--rail-active`, `--stage-line`, `--logo-filter` | The rail icon's box, the line around the panel, the white logo |
| `--item-bg`, `--item-ink`, `--item-shadow` | The picked row in the sidebar and in side tabs: `--grad-item` in Slack, grey in the others |
| `--placeholder` | The example text in an empty field: half the text colour in Slack, light and dark; `--ink-faint` in the others and in any new theme, so it passes AA |
| `--primary-ink` | Text and icons on `--grad-primary`: white, or dark where the button is gold or coral |
| `--sb-live`, `--item-live` | The working dot on a sidebar row, and on the picked row (`.sb-live`). `--green` in Slack, light and dark; a theme whose `--green` is made for its page sets its own here, 3:1 on both |
| `--sb-ring` | The focus ring of every control on the frame: `--accent`, or `--sb-text-strong` where the accent doesn't show on the frame (forest). The top bar, the rail and the sidebar have `.on-frame`, which hands it to the shared focus rule, so a new control there needs no ring of its own. The sidebar head's + sets `--focus-ring` to the stronger `--sb-text-strong` in every theme |
| `--item-badge`, `--item-ring` | On the picked row: the fill of the ADMIN badge, and the focus ring of the ⋯ button. Text and icons on that row are always `--item-ink`, never `--sb-text-strong` |
| `--quiet` | How strong the second line is on a marked row (the @ mention list, menus, a red Delete row): 80%, more where that fails 4.5:1 |
| `--fade-min` | The least strength for the other faded text, written `opacity:max(70%, var(--fade-min))`: the cost cap in a channel's header, a sidebar row's unread count. None in Slack, light and dark |
| `--surface-raised` | What floats over the page: menus, popovers, banners, modals. A step lighter than the page in dark themes |
| `--danger-fill` | Red behind white text (badges, a danger menu row). `--danger` is for text and borders |
| `--grad-tag`, `--grad-item-hover` | Purple behind white text: the Orchestrator pill, `.btn.accent` on hover |
| `--glass`, `--scroll` | Three numbers each: Activity cards over their gradient, scrollbar thumbs |
| `--portrait-*` | Portraits have a white background. In dark they stay on a light ground with a clean edge instead of fading into the card |
| `--code-*` | Code highlighting (`code.css`, highlight.js's GitHub rules on our tokens) |

`--tip-light-*` and `--tip-dark-*` (the tooltip's two looks) are the opposite: the same in every theme, so a new theme
sets nothing for them (see Tooltip).

Adding a colour:

1. Use an existing role token; it already works in every theme.
2. If none fits, add a token named for its role to the first block, then look at it in every theme and override it in
   the blocks where it doesn't hold: 4.5:1 for text, 3:1 for icons. Add the pair to `web/test/themeContrast.test.ts`.
3. Never write a `[data-theme="dark"] .something` rule: give the piece a token instead.
4. `--white` is only for text on a fill that is dark in every theme (`--grad-item`, `--grad-green`, `--danger-fill`). On
   `--grad-primary` the text is `--primary-ink`.
   On `--ink`, `--accent` or `--success`, which turn light in a dark theme, the text is `--surface`. A gap cut around an avatar
   or a badge is `--surface` too.

Adding a theme: a `[data-theme="<id>"]` block in `theme.css` and a line in `THEMES` (`theme.ts`). Nothing else lists
themes: the card in Appearance, the script in `index.html` and the tests follow. `themeContrast.test.ts` works out each
text on each surface it sits on and fails under AA, and fails when the accent, danger, warn and done colours come too
close to tell apart. It also finds everything drawn at part strength (`opacity`, a see-through text colour) and fails until
the new one is in its `PARTS` list with what it sits on. Run it with `THEME_REPORT=1` to see a theme's lowest pairs.

### Greys

Two grey sets: **neutral** for the content area, **purple** for brand surfaces. Components use the role tokens
below; the sets are what the roles point at, and what you reach for only when no role fits. Don't add a grey
between two steps: pick the nearer step.

| Neutral | Value | | Purple | Value |
| --- | --- | --- | --- | --- |
| `--gray-0` | #FFFFFF | | `--purple-50` | #FBF7FC |
| `--gray-50` | #FBF9FB | | `--purple-100` | #F3ECF5 |
| `--gray-100` | #F4F0F5 | | `--purple-200` | #E8DDEB |
| `--gray-200` | #ECE6ED | | `--purple-300` | #D6C9D9 |
| `--gray-300` | #E2DBE4 | | `--purple-500` | #7A3E85 |
| `--gray-400` | #D2CAD5 | | `--purple-700` | #52185A |
| `--gray-500` | #C2B8C6 | | `--purple-800` | #3F0E44 |
| `--gray-600` | #8A8190 | | `--purple-900` | #2B0A2F |
| `--gray-700` | #62596A | | | |
| `--gray-900` | #1F1A21 | | | |

The neutral set carries a hint of the frame's purple (stage 36), so the content area and the frame feel like one app.

Role tokens:

| Token | Step | Use |
| --- | --- | --- |
| `--ink` | gray-900 | Main text |
| `--ink-muted` | gray-700 | Secondary text, labels, icons |
| `--ink-faint` | gray-600 | Placeholders, disabled text |
| `--white` | gray-0 (#FFFFFF where gray-0 isn't white) | Text and icons on a fill that is dark in every theme |
| `--line-strong` | gray-500 | Borders of inputs and buttons, hover border of plain cards |
| `--line-dashed` | gray-400 | Dashed "add" and empty boxes, unticked checkboxes |
| `--line` | gray-300 | Borders of cards, panels, dividers |
| `--line-soft` | gray-200 | Row separators inside a list |
| `--surface` | gray-0 | Page, card, modal background |
| `--surface-muted` | gray-50 | Hovered row, code, table heads, done or answered cards |
| `--surface-hover` | gray-100 | Hovered icon button, tags, avatar placeholder, quiet fills |
| `--surface-pressed` | gray-200 | Pressed button, disabled button, loading shimmer |
| `--brand` | purple-500 | Border of the selected Activity card; `--grad-item` is the selected sidebar item |
| `--sb-text` | purple-300 | Sidebar text; the Activity list's day lines |

The frame (rail, sidebar, top bar) has its own gradients (`--app-grad`, `--sb-grad`,
`--top-bg`), plus `--frame` at set alphas for hovers on it. The Activity list uses
purple-50 to purple-300.

### Colours

Each colour has a strong value, a `-soft` background (pills, picked rows), a `-line` border and an `-ink` text colour
for text on the soft background.

| Family | Tokens | Use |
| --- | --- | --- |
| Accent (purple) | `--accent` #7A3E85, `--accent-hover` #6A2F75, `--accent-soft` #F5EEF7, `--accent-line` #DCC7E1, `--accent-ink` #6A2F75 | Links, picked state, focus ring, tabs, mentions |
| Accent bright | `--accent-bright` #9333EA, `--accent-bright-soft` #F3E8FD | Hover only: a card's border, a link-like label, the "Create agent" card. Saturated so the hover reads at a glance |
| Info | `--info-soft` #FAF6FB (with `--accent-line`) | Tip and hint boxes |
| Primary (teal) | `--primary` #0B7D65, drawn with `--grad-primary` | Primary button and Send only. Teal is used nowhere else |
| Success (green) | `--success` #0E7A56, `--success-soft` #E5F4EC, `--success-faint` #F2F9F5, `--success-line` #C9E6D6, `--success-ink` #0C6A4A | Done, "added", a finished onboarding step |
| Online | `--green` #2BAC76 | The live dot, done status dot |
| Danger (red) | `--danger` #D2335F, `--danger-soft` #FCEDF2, `--danger-line` #F2C2D1, `--danger-ink` #A1183F | Delete, errors, unread badges, inline code |
| Warn (amber) | `--warn` #E8912D, `--warn-soft` #FFF1DB, `--warn-faint` #FFF9F0, `--warn-line` #F3D29A, `--warn-ink` #8A4B00 | Only "needs you now": an approval waiting, cost near its cap, a memory warning, the In progress status |
| Gender | `--male` #2F6FDB, `--female` #D63F8C | Only the Male / Female tabs in Customize appearance: the `male` / `female` icon in its colour, and the picked tab filled with it |
| Yellow | `--yellow` #ECB22E | The In progress status dot and usage bar only. On Home the dot alone says a task's status, so a new theme's is 3:1 on the page (a deeper gold on a light one) |
| Highlight | `--highlight` #FFF9E0, `--highlight-flash` #FFE58A | A message opened from a link, briefly |
| Backdrop | `--backdrop` | Behind a modal |

### Gradients

Gradients are for brand surfaces, the primary button, picked states, headers, bars and empty states. Never behind
body text in a list, never inside dense lists. White text goes only on `--grad-green`, `--grad-item` and
`--grad-brand` (each stop passes AA, 4.5:1).

| Token | Use |
| --- | --- |
| `--grad-primary` / `--grad-primary-hover` | Primary button and Send (teal-green) |
| `--grad-green` / `--grad-green-hover` | Green. The "+ Create" button on expert and team cards (with `--shadow-green`); white text |
| `--grad-item` | Purple. Selected sidebar item, selected side tab (create agent page), the picked `.seg` button |
| `--grad-accent` | Purple. Progress, cost and usage bars; no text on it. In a new theme every stop is 3:1 on the bar's track (`--surface-hover`) |
| `--grad-warn` | A bar near its cap |
| `--grad-brand` | Big brand headers (Welcome hero); white text |
| `--grad-picked` | Background of a picked card: a faint purple wash (#FCFAFC → #F6EFF7), light enough that the card's text and the border carry the pick |
| `--grad-surface` | Empty states |

The agent placeholder colours in `Avatar.tsx` and the colours people pick for projects are data, not UI colours.

### Radius

| Token | Value | Use |
| --- | --- | --- |
| `--r-sm` | 4px | Inputs, tags, inline code |
| `--r-md` | 8px | Buttons (`.btn`, `.btn.small`), cards, menus, rows in menus and lists, popovers |
| `--r-lg` | 12px | Modals, big cards, question card, the project menu, the panel beside the rail |
| `--r-pill` | 999px | Pills, badges, round buttons |

Today's 2/3/5px become `--r-sm`; 6/9/10px become `--r-md`; 14px becomes `--r-lg`.

### Shadow

| Token | Use |
| --- | --- |
| `--shadow-rest` | Soft two-layer shadow for a card, button, tool row or approval card at rest |
| `--shadow-card` | A card on hover, a picked card |
| `--shadow-pop` | Menus, popovers, banners, toasts |
| `--shadow-modal` | Modals and the file panel |
| `--shadow-primary` | Under the primary button (a teal glow) |
| `--shadow-item` | Under the selected sidebar item (a purple glow) |
| `--ring` | `0 0 0 1px var(--accent)`: a picked card (next to its accent border) |
| `--focus-glow` | A focused input: the ring plus a soft 4px purple halo |

Shadows are tinted with the frame's plum, not pure black.

## Type

Lato. Body text is 16px (`text-base`), and so are the sidebar's rows, its project rows and its "Chats" title.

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

Weights: **400** for text, **700** for labels, buttons and emphasis, **900** for names and titles. These are the only
weights `index.html` loads from Google Fonts (plus 400 and 700 italic for italic text in messages); any other weight
is drawn with the nearest one, so don't write 500, 600 or 800.

## Spacing

Use `--space-4`, `--space-6`, `--space-8`, `--space-10`, `--space-12`, `--space-16`, `--space-20`, `--space-24`, and `--space-32` for gaps, margins and padding in authored CSS. The numbers are pixels. Use `--space-hairline` and `--space-tight` for small offsets in dense controls. `--space-section` and `--space-page-end` cover shared large page spacing. Keep breakpoints, panel sizes, and geometry that follows the size of another element with the layout they control.

## Shared pieces

Use the React controls in `web/src/components/ui/Controls.tsx` for new UI. Each renders a native element so form submission, focus, keyboard handling, and labels work normally.

| Component | Use |
| --- | --- |
| `Button` | Text actions. Choose the default neutral style or `primary`, `accent`, `danger`, or `link`; use `compact` in dense rows. Use `plain` within a compound control, such as a menu, card or tab strip that supplies its own appearance. |
| `IconButton` | Icon actions. Supply `aria-label` and `data-tip`. Use the standard style in content and `plain` for a styled surface such as the image viewer. |
| `TextField` and `TextArea` | Text entry. Use `inline` where a search box or inline editor supplies its own frame. Keep browser affordances for checkboxes, radio buttons and file inputs. |
| `Tabs` | The wrapper for tabs or segmented choices. Use the appropriate style and set ARIA roles and keyboard behavior for the group according to its purpose. |
| `Pill` | Compact status, priority or metadata labels. Use the existing tone and size classes documented below. |
| `Card` | Surfaces for Home, settings details, Tasks and Activity. Use the feature's style and matching semantic element. The feature still handles support for dragging or selecting. |

| Piece | Where | Notes |
| --- | --- | --- |
| Buttons | `.btn`, `.btn.primary`, `.btn.danger`, `.btn.small`, `.btn.accent` | `.btn.accent` fills with `--grad-item` (purple), white text/icon: a filled button for an action that needs more weight than `.link-btn` but isn't the page's one primary action (e.g. Stop on the generating-portrait card) |
| Icon buttons | `.icon-btn`, `.more-btn` | `.more-btn` is the `⋯` that shows on hover |
| Text buttons | `.link-btn`, `.link-btn.quiet` | `.quiet` keeps the text's own colour and weight and underlines on hover |
| Inputs | `.field`, `.field.mono`, `.search-field`, `.seg`, `Select.tsx` | Every dropdown or filter — Model, Language, Tone, Sandbox, Mind, Status, Priority, Sort — is `Select.tsx`, never a native `<select>`: a `.field`-styled button (`.select-field`) that opens the popup itself (`openSelectMenu` in `menu.tsx`), our own `ctx-menu`, left-aligned under the trigger and at least as wide as it, with a check on the current value, instead of the browser's native dropdown. It takes `options: {value, label}[]`; a modifier class (e.g. `.agents-sort-select`) can resize and re-round it to match a control it sits beside. A `.link-btn` with an icon underlines the icon and text together on hover. `.seg` is the segmented switch (buttons with `aria-pressed`, or radios with `aria-checked`); `.seg.wide` gives each button 96px and the height of a `.field`, for a form row |
| Tabs | `.tab` (dialogs), `.task-tab`, `.act-tab` | `.tab` (Details modal's About / Summary / Code changes, the agent edit page's About / Memory / Summary) is 15px text, bold, 13px top/bottom padding, 24px apart, the active one underlined `--accent`. `.task-tab` (Tasks' Board / List) is 36px tall, 15px text, a 20px icon: Board is `kanban`, like Notion's: an irregular grid of solid cards, three top-aligned columns of 2, 3 and 1 (the same whether picked or not); List is `rows`. In the list view task rows are 48px tall and each status row's add button is a purple 20px `plus` (`.icon-btn.task-add`, 32px, `--accent-soft` on hover). Beside them, New task is a bigger primary button (`.btn.task-new`, 40px tall, 15px text) |
| Pill | `.pill` + `accent` / `success` / `danger` / `warn` / `dark` | Grey by default. `.solid.danger` is white on red. `.framed` adds a border and 13px text (header chips); `.framed.warn` / `.framed.danger` colour the border too. `.square` is a 4px-corner tag. `.lg` is the 24px status pill. `.num` lines up figures. `.link` is a clickable framed pill |
| Card | `.card`, `.card.lg`, `.card.pickable` | On the Agents page, an expert card's `+ Create` (`.tpl-create`, a small button filled with `--grad-green`) shows only on hover or focus and does what a click on the card does. `.pickable`: hover bright purple, focus ring, picked with `aria-checked="true"` or `data-picked="true"`, off with `data-off="true"`. Page classes (`.tpl-small`, `.imp-card`, `.agent-card`, …) add only size and inside layout |
| Hint box | `.hint-box` | Light blue box with a message (tips, "how this works") |
| Empty | `.empty` with `.empty-title` and `.empty-text` | Dashed box for "nothing here yet" |
| Banner | `.notify-banner` | Top of the screen; `.warn` only for things that need you |
| Modal | `<Modal>`, `<ModalHead>` and `<CornerClose>` in `components/Modal.tsx` | Backdrop, box, Esc and a click on the backdrop close it, focus stays inside and goes back where it was. `busy` blocks closing; `top` puts a confirm above another modal. The close button sits 12px from the top and right edges, with space for titles to wrap beside it. The file panel, image lightbox and task detail use the same corner position. Size the box with `className` (`w-[480px]` small, 520–680 forms, 1120px wide). Creating and editing an agent are pages, not modals (see Agent pages) |
| Settings modal | `SettingsModal.tsx` (`<SettingsModal>`, `<SettingsGroup>`; `.settings-modal`, `.settings-nav`, `.settings-pane`, `.settings-group`, `.settings-list`, `.settings-row`) | The frame of every settings modal, like Slack's Preferences: 960px wide, 85vh up to 720px tall. The title (with an optional avatar) and × sit over a 1px `--line`; under it a 208px `--surface-muted` column lists the sections (`.new-agent-tab`: icon and label, the picked one filled with `--item-bg`), and only the picked section shows on the right, scrolling by itself. Pass `sections` (`id`, `label`, `icon`, `content`) and hold which one is picked. A section can have a `count` at the end of its row and `unsaved`: a dot on the row, and closing (×, Esc, the backdrop) asks before discarding, naming the sections. `busy` blocks closing while a save runs. Every section stays mounted, so switching never loses what was typed. `fill` makes a section as tall as the modal, for an editor that scrolls inside itself. Inside a section, each setting is a `<SettingsGroup>`: a 15px black label, an optional line of muted 14px help, the control, then its own error; groups are split by a 1px `--line`, with no cards. A list of things with an action each is a `.settings-list` of `.settings-row`s; `.settings-row.boxed` is one on its own. No footer: each setting has its own button next to it |
| Project settings | `WorkspaceSettingsModal.tsx` | A settings modal with General (logo, name, Delete project last), Folder (the path in full, Change…; an `.empty` box with a primary Choose folder… when it isn't set on this laptop; when the saved folder was moved or deleted, a second `.empty` box under the path says so with a primary Fix it…, the same prompt as the banner (`resolveMissingFolder`), and the Git group is left out; the git branch), Worktrees (a row per branch with its path, a "Folder missing" `.pill.square`; old per-agent worktrees in a second group) and Team memory (`MemoryEditor` with `fill`: files on the left with + New topic always in view under them, the text taking the height, the size line and Save under it; an edited file says "Unsaved" in place of its size; saving over a file an agent changed asks Overwrite or Keep editing, which keeps the edits) |
| Account settings | `AccountSettingsModal.tsx` | A settings modal for what is yours in every workspace: Profile (display name with Save name; a 160px photo beside Upload photo, Remove photo and the avatar grid, then Save photo, with Cancel while a pick isn't saved), Appearance (the theme: a `.card.pickable.theme-card` per theme, four in a row, each with a 112px `.theme-preview` of its sidebar and chat and its name; native radios, so the arrow keys move and pick; applied right away), Notifications (one checkbox, saved right away; why it's off when the browser blocks it) and Tips. It is the only place to edit the profile. The avatar menu's two rows are two doors into it: Profile opens the Profile section, Account settings opens Appearance, the first one after it. It is the store's `account`, not a `panel`, so it opens over the create and edit agent pages and their unsaved edits stay. A new section is an id in `AccountSection`, a component built from `<SettingsGroup>`s and a line in `sections` |
| Profile menu | `MeMenu` in `Rail.tsx` (`.me-menu`) | Opened by your avatar at the bottom of the rail, 24px above the window's edge; the menu's bottom lines up with the avatar's. It has your photo and name, a line, then Profile (`user`) and Account settings (`gear`), each with its 18px icon first. 240px wide, 6px padding above and below and 10px at the sides. The marked row (hovered or focused) is `--accent-soft` with `--accent-ink` text and icon, like the right-click menus. ↑ ↓ Home End move, Enter picks, Esc closes; focus goes back to the avatar, also after the modal it opened. Its rows are `.ws-menu-item`s styled under `.me-menu` only |
| Dialogs | `ask`, `tell`, `promptText` in `dialog.tsx`, drawn by `<DialogHost />` in `App.tsx` | Our confirm, alert and prompt: never the browser's `confirm()`, `alert()` or `prompt()`. Each returns a promise (`if (!(await ask({ ... }))) return;`). A `top` 480px `<Modal>`: a short question as the title ("Delete #launch?"), a muted body (`.dialog-body`, long paths wrap, paragraphs 12px apart) saying what happens and what is kept, then Cancel and the action named on its button ("Delete", "Clear history", never "OK"). `danger: true` for deleting, clearing or overwriting: a red `.btn.danger` and focus starts on Cancel. `tell` has one OK button (errors, titled "Something went wrong" unless given). `promptText` adds one `.field`, trimmed, the button off while empty. `choose` offers several actions after Cancel (the first is primary, one may be `danger`) and resolves to the picked `value`, or null on Cancel: the missing-folder prompt (`resolveMissingFolder` in `menus.ts`: "Choose new location…" or "Remove project", which keeps the confirm that history is deleted) uses it. A missing folder also gets a one-line warn banner (`MissingFolderBanner` in `LaptopBanners.tsx`: "<name>'s folder was moved or deleted.", the name truncating, no path) with "Fix it…", which opens the same prompt, and "Not now". "Not now" or a cancelled prompt hides it for that project and path until the app reloads or the folder is found again. `.wrap-any` lets a long path wrap. Shared confirms (delete agent, clear a DM, remove a project) live in `menus.ts` |
| Engine switch | `SwitchNotice.tsx` (`.switch-notice`), `engineSwitch.ts` (its wording), the `handover` note in `MessagePane.tsx`, `SummaryPanel.tsx` | Saving another "Runs on" for an agent that is replying asks with `choose`: "Builder is still replying", naming the chats when it isn't just its DM, then Cancel, a primary Switch when done and a plain Switch now. An idle agent switches with no question. While a switch waits, one line says what for ("Builder switches to Codex when this reply is done. New messages to it wait for Codex.", then "Claude is writing a summary for Codex…") with a small Cancel switch on the right: a `.queue-strip` above the message box in each of the agent's chats, and a `.hint-box` under Runs on in its settings, where the engine it is going to is the picked one. The text wraps; it is never cut. When it goes with the focus on its button, the focus moves to the message box, or to the picked engine in the settings. Once switched, a centred system note in the chat says so, with a View summary `.link-btn` that opens the Summary tab, or why there is none and what the new engine starts from instead |
| Expert cards | `AgentsPage.tsx` `Templates`, the create page's Templates tab | Each template's face is `TemplateFace` (in `Avatar.tsx`): a head crop of the portrait it starts with, picked from its id. On the Agents page's Explore cards it is 64px (`size="medium"`), centred beside the name and category. On the create page's Templates tab the search box is 360px wide and each card (`.tpl-small`) has the face large (88px, `TemplateFace size="large"`) in its own left column, with the name, description and tags stacked on the right (`.tpl-small-body`). Teams (chip, cards, the create page's link to them) are hidden until `showTeams` is passed |
| All agents grid | `AgentsPage.tsx` `AllAgents` | "Your agents" plus its count sit together as one `.agents-title`; the count is `.agents-count`, a grey pill (24px, `--r-pill`), not bare text, so it reads as attached to the title. To its right, a `sort` `Icon` (↕) then "Sort" then the sort `Select` (`.agents-sort-select`, 40px tall, `--r-lg`: matches `Create agent` beside it, not the plain `--r-sm` of an ordinary `.field`); `Create agent` is bigger than a normal `.btn` (`.btn.agents-new`, 40px tall, 15px text, `--r-lg`, a `plus` icon before the label) |
| Create agent page | `NewAgentPage.tsx` | Side tabs are where you start: From scratch, Templates, Import. A picked template opens its form inside the Templates tab (still highlighted), titled with the template's name and nothing under it; there ← Back goes back to the template grid (the form keeps its edits), and the card shows an `Editing` pill. Each start keeps its own form, so switching tabs loses nothing. In Import, a card whose file will be linked instead of copied (an agent repo such as opstack) has a `linked` `.pill.square` after its model, with the file in the tooltip, and the note above the list says what linking means |
| Menus | `menu.tsx` (`.ctx-menu`) | Right-click and `⋯` menus; the active row is `--accent-soft` with `--accent-ink` text. Popovers: `.ws-menu` (the Create menu and the profile menu), `.mode-pop`, `.link-box`, `.emoji-picker`. A row can carry a `hint`: a second line under the label (`.ctx-hint`, 13px, `--ink-muted`, wraps at 240px) saying what the option does. Mark as unread uses the `unread` icon, a double tick. An agent's menu has Status → (`smile` icon) with At work / Vacationing 🌴, each with a hint, checked on the current one; a vacationing agent shows 🌴 after its name in the sidebar. Under it, `crown` Set as Chief of Staff (greyed out with the reason as its hint for a non-Claude agent or one on vacation); it asks first with a `confirm()`, which adds "The Chief of Staff only reads in channels; it won't do hands-on work there." for an agent that can edit files or run commands. On the Chief of Staff itself there is no Chief of Staff row and no Delete agent (both hidden, not greyed out), and Vacationing is greyed out. A channel's menu has Rename (a `prompt()`; a work channel's card is renamed too), `archive` Archive (hint: its card goes too), and on a discussion `task` Make this a task. An archived channel's menu (opened from an old link or search) is only Open, Learn from this session and Delete channel: there is no Unarchive (stage 47). A task's menu has a checked `Waiting on you` toggle instead of Assign to, and Archive above Delete; deleting either side warns when the branch has unmerged work |
| Chat | `.msg-row`, `.tool-row`, `.approval-card`, `.qc` (questions with options), `.ask-card` (a Chief of Staff's plain question, same look as `.qc`), `.plan-card` (a plan to approve), `.live-bubble`, `.queue-strip`, `.file-card`, `.route-chip` | |
| Message actions | `MessageActions.tsx` (`.msg-actions-track`, `.msg-actions`, `.pill.reaction`) | Like Slack's hover bar: four 28px `.icon-btn`s, 👍 Like, 💩 Dislike, `copy` Copy text and `reply` Reply with quote, in a small `--surface-raised` bar (1px `--line`, `--r-md`, `--shadow-card`), 16px from the right and 12px over the message's top edge. The middle of its buttons stays inside the message, so a straight move to one never crosses a neighbour and loses the bar. It shows on hover or focus, one per message however many paragraphs it has, and the whole message is tinted `--surface-muted` with it. On a message half under the header, or taller than the window, it stays 4px under the header (the last sliver of a message takes it along). One Tab stop per message; ← → Home End move inside it. A message has a like or a dislike, not both, and the same one again takes it off; the picked one has a 1px `--accent` edge on `--accent-soft` in the bar (hover is only a fill) and stays under the message as a `.pill.framed.reaction` (a click takes it off). The choice is saved with the message and has no effect yet: agents never see it. Reply quotes the selected text, or else the whole message. A message without text has no copy or reply, an archived channel has only copy, and a reply still being written and system notes have no bar. Right-click has Copy selection, Copy text and Reply with quote; no `⋯` here. 👍 and 💩 are the two emoji that stand in for icons |
| Mode menu and plan card (stage 40) | `ModeMenu` in `ModeSwitch.tsx` (`.mode-btn`, `.mode-pop`), `PlanCard.tsx` (`.qc.plan-card`, `.plan-body`, `.plan-actions`, `.plan-change`) | The mode menu sits in the composer's bottom bar, immediately left of Send (its popover opens upward, right edges aligned): Work (`briefcase`, a suitcase), Discuss (`chat`) and Plan (`clipboard`) in a work channel; Work and Plan in a DM, each with a DM-specific line; none in a discussion. In Plan mode the button is `--accent-soft` with `--accent-ink` text so it's clear nothing will change yet. The plan card uses the question card's frame (`.qc`, `--r-lg`) and is pinned above the message box the same way ("X has a plan for you", Show in chat). Under a `PLAN` kicker the plan is markdown in `.plan-body` (`--surface-muted`, 1px `--line`, `--r-md`, scrolls past 40vh). `.plan-actions`: a primary `check` Approve (auto-accepts edits; ⌘Enter), `Approve, ask before edits` (hidden in a DM whose engine can't ask for approval), and `edit` Keep planning pushed right, which swaps the row for a 3-row `.field` "What should change in the plan?" with Cancel and a primary Send back (Enter sends, Esc cancels). Answered, it collapses to a `.qc-compact` line: `clipboard` Plan for you and a pill ("Approved · auto-accept edits", "Sent back: …"), with a Show plan `.link-btn`. The copy in the message list while it's pinned shows the plan's first lines, faded out (`.plan-body.clip`) |
| Progress updates | `.update-plan`, `.update-done`, `.tool-group`, `.tool-note` | An agent's plan (`post_update` kind plan) reads as its own text, the steps as a normal markdown list. A step done (`.update-done`) is one line after a `check-circle` icon (14px, `--success`). Text the agent wrote between tool calls is folded into the tools row next to it (`.tool-group`, "Read 1 file, ran 3 commands"): its "Show details" label (`.tool-group-more`, `--ink-faint`, shown on hover, focus or when open) expands to every call and the folded text (`.tool-note`, `--ink-muted`) in order. Only the text before the first call and after the last one stays in the chat |
| Avatars | `Avatar.tsx`, `ProviderLogo.tsx` | An agent's photo is, by default, a head crop of its portrait (`avatar: 'portrait'`, `.portrait-face`); with None picked, a head crop of the faceless figure (`none.webp`). Imported agents (Claude, Codex, Gemini, Grok files and Minds) start this way: default avatar, no portrait. An uploaded image replaces it; only Remove photo (the ×) shows the initial on a colour picked from the name (`PLACEHOLDER_COLORS`, not editable) |
| Agent form | `AgentForm.tsx` | Identity is `.identity-row`: name and description on the left, a 128px profile photo (1px `--line` border) under an "Avatar" label (`.identity-photo-label`, like the other field labels) on the right with Upload photo, then Use default / Remove photo (`.link-btn`s) centred under it (like Slack). Use default (shown whenever the photo isn't already the portrait crop, i.e. an upload is pending or saved, or the avatar is a legacy emoji) switches back to a head crop of whichever portrait is picked in the panel (the faceless figure when that's "None"); Remove photo (shown whenever something other than the initial is showing) forces the plain initial regardless of the portrait pick. Section headings (`.agent-section > h3`) are `--ink-faint`; sections are 28px apart. Description is a 4-row box, Instructions (stored as `persona`) a 16-row box (the main prompt) with a `maximize` `.icon-btn` on its label row that opens it in a 1120px, 90vh modal (`.expand-modal`, `top`): a ← `arrow-left` Back button before the title instead of ×, since it's a step inside the form, one big `.expand-field`, and a character count and Done in `.expand-foot`; Language and Reply length share a row. Permissions' Ask before running and Disallowed tools are 4-row `.field.mono` boxes, then a Use my Chrome checkbox (engines with `chrome`) laid out like Codex's Network access. A linked agent (`source`) shows its Description and Instructions read-only (`.field[readonly]`: `--surface-muted`, `--ink-muted`), with the file's path in the hint under Instructions, the file's own tool limits in the Disallowed tools hint, and, when the file can't be read, the reason in `text-danger`. Add skill keeps its label while the Finder picker is open (it's only disabled). Every engine but Minds gets a Skills section (`SkillsField.tsx`): the picked folders in `.skill-list`, one `.skill-row` each (a `file-text` icon for one skill or `folder` for a folder of skills with a `.pill.square` count, its description or skill names, the path in `.skill-path`, and an × to remove; a folder that comes from a linked agent's file is listed first with a `linked` `.pill.square` instead of the ×), then an `Add skill folder…` `.btn` that opens the Finder picker with hidden folders shown. Model is a `Select` whose first option is Auto (the engine's default), then the engine's models (`CLAUDE_MODELS`, or the CLI's probed list), plus a stored model not in the list. "Runs on" is `.engine-grid`, a 2×2 grid of radio cards (`.card.pickable.engine-card`). On both agent pages, `PortraitPanel.tsx` (`.portrait-panel`) is a white card to the right of the form that stays in view while the form scrolls (sticky): the whole full-body portrait from `web/src/images/portraits` at the card's full width, never cropped, in a 2:3 frame (`.portrait-frame`, so None keeps the size). The image's bottom 15% fades to white. Under it, in the same card, `.portrait-nav` is a white pill in its own centred row (‹ n of N › | Select, Select at `text-ui`). On the image, `.portrait-tools` sit in the top-right corner, two `.portrait-tool`s stacked: a 40px white circle (`--line-strong` border) with the icon and the label under it, outside the circle (12px regular, a white halo so it reads over the image); on hover the circle's border and the icon and label turn purple. Select opens a 640px modal (`PortraitPicker`, "Choose an appearance") with every portrait as a 2:3 `.card.pickable.portrait-option` in `.portrait-grid`, None first; the current one is picked (with a check), and a click picks and closes. The tools are `sparkle` Customize and `dice` Random, which jumps to a random other portrait. Customize opens a 640px modal (`PromptModal`, "Customize appearance") with the prompt Codex will draw from, already filled in with a fresh random man (`server/src/portraitTraits.ts`, one keyword per slot mixed PFP-style), in an editable `.field.prompt-field` box. Above the box, Male / Female tabs (`.seg.wide.gender`, a `male` icon in `--male` blue and a `female` icon in `--female` pink; the picked one is filled with its colour, white icon and text) swap in a new random man or woman; it opens on Male; beside the tabs a `refresh` `.icon-btn` rerolls another random prompt for the same gender. Its footer (`.expand-foot`) has the character count, Cancel and a primary Generate Image, which closes the modal and starts the drawing (two built-ins go along as style references). "None" (no portrait) shows the faceless figure `images/portraits/none.webp` (`PortraitNone`, `.portrait-none-img`; `none.*` is never in the pick list, and it's also the None card in the picker and the profile page's empty portrait). While Codex works (1–2 min) that figure stands in for the portrait, with a slow opacity breathing (1 → 0.4, 2.4s) and a loading-skeleton shine: a brighter, bluer copy of the figure (`.portrait-shine`) seen through a diagonal band that sweeps across every 1.8s, so the light only lands on the figure (both off under reduced motion). "Generating a new portrait…" with a seconds count and a Stop `.btn.accent` (filled purple, a `stop` icon) sits on a small white card centred over the image (`.portrait-busy`), Customize is disabled, and the form stays editable; an error shows under the image with Try again (same prompt). Generated portraits are saved to `<data>/portraits` (synced) and come after the built-ins in ‹ ›. Without Codex, Generate Image opens `CodexSetupModal.tsx`: two numbered steps (`.codex-steps`; the current step's mark is `--accent`, a done one a check on `--accent-soft`), Install Codex (the server runs `brew install codex`, or npm without Homebrew) and Sign in (runs `codex login`, which opens the browser; the modal polls until it's done), each with its command in a `.copy-code` to copy, then a primary Generate Image that carries on with the same prompt. It is the biggest thing on the page: 260–380px wide (34% of the page, less on a short window so it and the button under it always fit), and the form column takes what's left. Hidden under 900px. On the edit page a new pick already counts as unsaved (Save changes turns on, like any other field) and is saved with the rest of the form |
| Sidebar (stage 47) | `Sidebar.tsx` (`.sb-head`, `.sb-title`, `.sb-section`, `.sb-section.project`, `.sb-item.nested`, `.sb-project-tag`, `.sb-project-warn`, `.sb-more`), `sidebarOrder.ts` | Every project shows at once, like Codex: there is no selected project and no switcher (the rail starts with Home). The head (`.sb-head`, 49px) reads "Chats" (`.sb-title`, 16px black, `--sb-text-strong`) with the Create menu's + at its right edge. Sections, top to bottom: Starred (only when something is starred), Direct messages (the Chief of Staff first; + Create agent on hover) and Projects (+ Create project on hover); each opens and closes, remembered in this browser (`agent-chat.closedSections`). **A project is only a group, never a page**: its row (`.sb-section.project`, one step in from the section titles: the chevron lines up with the DM avatars) has the chevron and the name, and both open and close it; which groups are closed is remembered in this browser (the store's `closedProjects`, `agent-chat.closedProjects`). Its tooltip is the name and the folder. On hover or focus a + (Create channel in this project) and a ⋯ float over the end of the row (`projectMenu` in `menus.ts`: Project settings, Team memory, Open board, Create channel, then Open in Finder, the folder row and Remove project; right-click opens the same menu). Project settings and Team memory open for that project (`workspaceSettings` carries its `workspaceId`). A project whose folder is missing on this laptop has an always-visible `warning` button (`.sb-project-warn`, `--sb-text-strong`) that opens the Fix it prompt (`resolveMissingFolder`). A closed project's row ends with the working dot when an agent works in any of its channels, and the sum of its unread and needs-you items: a red `.sb-badge` when something needs you, else a quiet `.sb-count`; the name goes bold while it has any. Its channels (`.sb-item.nested`, their icons under the project's name) are `#general` first, then the busy ones (needs you, or an agent working), then the rest, each by newest message (`lastMessageAt`); they glide to their new place (`layout`, `spring`) and aren't dragged. An open group shows 5, then "Show more (n)" (`.sb-more`, lined up with the names; "Show less" once open); a busy channel or the open one is never hidden behind it, so a group may show 6 or 7. A channel row is a `hash` (`#general`, an old discussion) or `branch` (a work channel) icon, its name, and one mark on the right: the red needs-you badge, else the working dot, else the unread count (`.sb-count`). A starred channel is also listed under Starred, with its project after its name in small text (`.sb-project-tag`, `text-xs`, the first thing to give way). DM rows keep the live dot and the red badge. Opening a channel from Home, Activity, search, a notification, a task, Back / Forward or a link opens its group if it was closed (`revealConversation`), marks the row, and scrolls it into view once the fold is done; other groups stay as they were, and a row already in view never scrolls. The missing-folder and needs-path banners follow the open channel's project only. Until each DM gets its own project (lane B), the store keeps `selectedWorkspaceId` only for DM turns; nothing else reads it. Open board (and Home's board links) go through `openProjectBoard`, which sets the Tasks page's Project filter, and a task link goes through `openTask`, which opens it on the one board (see Tasks page) |
| Create menu | `CreateMenu.tsx` (`.sb-head-action`, `.ws-menu.create`) | The + at the right end of the sidebar's head, after "Chats": a 28px button with an 18px `plus`, tooltip "Create". It opens a 220px menu under it: Create agent (`user`), Create channel (`hash`), Create project (`folder`), each opening the same page or modal as its other buttons, through `leaveEditor`. Create channel is greyed out only when there is no project, with the reason under it ("Create a project first"); otherwise its Project select starts on the last project a channel was created in, else the first (see Create a channel modal). Using a team (`TeamModal.tsx`) asks for the project the same way. A project row's + and its ⋯ → Create channel open it for that project. It is drawn by `DropMenu`: ↑ ↓ Home End move and skip a greyed-out row, Enter picks, Esc, Tab or a click outside closes it, and the focus goes back to the +, also after the modal it opened. Opened with the keyboard it starts on the first row; with the mouse no row is marked until you point at one |
| Drag to reorder | `.drop-line`, `.drop-line.on-dark` | Task board cards, the sidebar's Starred rows (one order across every project), its Direct messages and its projects drag with native drag events (mouse only). A project drags by its row, with its channels along, and keeps its place on the server (`workspaces.position`; a new project goes last). The channels inside a project don't drag: they follow activity. The row being dragged goes to 40% opacity (`.task-card.dragging`, `.sb-row.dragging`, `.sb-project.dragging`); a 3px pill line shows where it lands: `--accent` on light surfaces, `.on-dark` (`--sb-text-strong`, inset 16px) on the purple sidebar, where `--accent` doesn't show. The Chief of Staff's DM row doesn't drag (it's always first) |
| Details modal | `DetailsModal.tsx`, `.details-tabs`, `.details-body`, `.details-stack`, `.details-card`, `.details-card-title`, `.details-field`, `.details-label`, `.details-grid`, `.details-short`, `.details-card.rows`, `.details-row`, `.details-members`, `.avatar-more` | Like Slack's, 760px wide: the tabs sit on white, the body is `--surface-muted` with each section in its own white card (1px `--line`, `--r-lg`, `--shadow-rest`, 20×24px padding, 16px apart). A channel's tabs are About (Branch, Agents and Cost cards, then Usage and the Clear history / Delete list), Summary (a card per agent whose old engine wrote one when it switched, "Builder's switch from Claude to Codex", whose small Edit swaps the markdown for a `.field` with Cancel and Save summary (primary in the modal, plain on the Edit agent page, which has Save changes in view); then the rolling summary, read-only markdown in `.details-summary`, titled "The conversation so far" when there are both; or an `.empty.col` "No summary yet") and, on a git branch, Code changes (the branch against main, with Merge / Open PR; an `.empty.col` "No code changes yet" until the agents commit). The chat's mode (Work / Discuss / Plan) is not here: it's switched from the composer. Inside a card: `.details-card-title` (15px, 900, a pill such as "$5.82 spent" can sit at its right), then fields 20px apart, each a `.details-label` (14px bold), the input and a `.hint`; two short fields share a `.details-grid` row; the cost cap is `.details-short` (200px). A channel's tab row ends with `.details-members` (never wraps): the first three members' avatars in an `.avatar-stack` (28px, overlapping by 6px, each with a 1px `--line` border so white portraits don't melt into the white modal, and a 3px white halo so the borders never touch), a `+N` `.avatar-more` chip for the rest, then a purple `Members (N)` `.link-btn` with a trailing `chevron-right`; a click opens the Members modal. A `.rows` card holds clickable rows split by `--line` (Clear history, Delete…), each ending in a `chevron-right` `Icon` (not the literal `›` character, which reads too thin and squeezed at this bold weight); a delete row is `text-danger`. The Save changes footer shows on About only. A channel's settings only: a DM's are the Edit agent page, whose tabs are About / Memory / Summary. Closing or Members with unsaved edits swaps a discard question (`.discard-overlay`, `.discard-card`) in over the same box, since it's already a modal |
| Agent pages | `NewAgentPage.tsx`, `EditAgentPage.tsx` (`.agent-editor`) | Creating an agent (Create agent, a template's + Create) and a DM's settings (the DM header's More → Edit Settings, Edit Settings on the agent's profile) are pages, not modals: they replace the view and hide the sidebar, keeping the rail and top bar. `--surface-muted` background; content capped at 1400px with 24px side padding (16px under 640px), never stretched to the window. Above the head, "← Back" (`.link-btn.agent-editor-back`, purple, 15px text, 16px `arrow-left`). Head (`.agent-editor-head`): the `text-title` title (the edit page adds the avatar, the engine pill and View Profile on the right: a 40px `.btn.agent-editor-profile` with a `user` icon, 15px text, `--r-lg`). The create page's title is "Create new agent" on From scratch. Body (`.agent-editor-body`): the create page's side tabs (184px, sticky, 16px side padding), the content, then the right column (`.agent-editor-side`, sticky): the portrait card with a full-width 44px Create / Save changes 20px under it (no Cancel: Back does that) (the create form's `.form-actions` is portalled there through `AgentForm`'s `actionsIn`). Under 900px the portrait hides and the button becomes a sticky row at the bottom of the window. The content sits straight on the page background, with no card or border behind the fields (`.agent-editor-card` only sizes the column, with 120px under it); the Import tab's action row (`.agent-editor-foot`) sticks to the window's bottom on `--surface-muted`, with only a right-aligned Import button sized like Create (44px tall, at least 200px wide; no Cancel). Its toolbar's Select all and Clear are `text-ui` `.link-btn`s, 16px apart. Each import card's avatar (`.imp-avatar`) is a fixed 88px square, the same on every card whatever its text. Import cards can be picked several at once, so their mark (`.imp-check`) is a 20px square with `--r-sm` corners, like a checkbox, never a circle. The edit page's content is About / Memory / Summary tabs; there its `.details-card` sections lose their card too and are split by a 1px `--line` instead, except the Clear history / Delete list (`.details-card.rows`), which stays a white card Back, View Profile and leaving from the rail, top bar (back, forward, search) or project menu all go through `useLeaveGuard`: with unsaved edits they open `DiscardChangesModal` on top of the page |
| Agent profile | `AgentPage.tsx` (`.agent-profile`) | Opened from the DM header's More menu (`More` + `chevron-down`, a `.ctx-menu` with `user` View Profile and `wrench` Edit Settings; a channel's header keeps Details). `--surface-muted` background, content capped at 1180px with 32px side padding. "← Back" (`.link-btn.agent-editor-back`, like the agent pages) returns to the DM. Hero (`.profile-hero`): name (`text-title`), description (15px, `--ink-muted`), framed pills, and Message / Edit Settings on the right (40px, 15px text, `--r-lg`, with icons). Left column (`.profile-main`, 20px apart): the figures in `.card.lg.profile-stats` (Spend; no token counts): one row of cells (`.profile-stat`: 13px bold label, 25px black value, 13px sub) split by `--line-soft`; then `.profile-card`s (20×24px padding, `text-lead` title): Cost by conversation (8px pill bars on a `--surface-hover` track), Recent activity and Tasks. A Recent activity row (`.activity-row`, 14×12px padding, split by `--line-soft`) has the conversation (15px bold, a `hash` icon for a channel) and the time (13px, muted) on top, the reply as two lines of plain text under it (14px, `--ink-muted`, 1.55 line height, markdown marks dropped), and the cost on the right at `text-lead`, black weight. Recent activity and Tasks show 10 rows a page with a `.pager` under them (open tasks first, then completed, each page showing the group heading it's in). Right column (`.profile-side`, sticky, 240–340px): the whole portrait in a `.portrait-panel` / `.portrait-frame` (no link under it; Edit Settings changes it). With a portrait the hero has no avatar; when the page is under 820px wide the portrait column hides and the 72px avatar comes back |
| Tooltip | `data-tip="…"`, drawn by `<TooltipHost />` (`tooltip.tsx`, `.tooltip`) | See Tooltip below |
| Pager | `.pager` (`usePage` in `AgentPage.tsx`) | Under a list longer than 10 rows: "1–10 of 42" (13px, muted) on the left; on the right ‹ and › `.icon-btn`s around the page numbers (`.pager-num`, 32px, 14px bold; the current one `--accent-soft` with `--accent-ink`). Over 7 pages it shows the first, the last and the ones next to the current page, with … between. A 1px `--line-soft` line above it |
| Discard changes modal | `DiscardChangesModal.tsx` | A `top` `<Modal>`, 520px, roomy (28px padding, 32px above the buttons): the `text-title` question "Discard your unsaved changes?", a muted line saying the edits will be lost, then Continue Editing (`.btn`, focused) and Discard Changes (`.btn.danger`). Esc, × and the backdrop mean Continue Editing |
| Members modal | `MembersModal.tsx` (`.add-member-row`, `.member-item`) | The only place to add or remove a channel's agents, opened from the header's member count or Details' top-row "Members (N)". The "Add agents" row at the top is `--accent` text with an `--accent-soft` + icon; a click turns it into a `.search-field`. Typing swaps the member list for every matching agent (name or description): not added yet first, with `+ Add` (`.btn.small`); already in dimmed (`.member-item.added`) with a disabled `✓ Added`. Esc or × closes the search. The list starts with you, "Name (You)" with your avatar and no `⋯`, then the Chief of Staff tagged `Admin · Orchestrator` (`.pill.orchestrator`: white on `--grad-accent`), whose `⋯` has View details only: it is in every channel and can't be removed. Every other member's always-visible `⋯` has View details and a red Remove from channel. An archived channel has no Add agents row and no Remove |
| Create a channel modal | `NewChannelModal.tsx` (`.new-channel-path`, `.btn.member-pick`, `.search-field.form`) | 640px, up to 820px tall, laid out like the Details modal: the head over a 1px `--line`, a `--surface-muted` body that scrolls with a white `.details-card` per section, and a footer that stays put (a muted "what's missing" line or the error on the left, Cancel and a primary Create channel on the right). Channel card: Project (a `Select` of every project, filled in with the project whose + or ⋯ opened it, else the last one a channel was created in, remembered in this browser by `lastProject.ts`, else the first; its folder under it in a one-line mono `.hint`, `.new-channel-path`), Name (a `.search-field.form` with a `hash` icon, sized like a `.field`), Kind (a `.seg`, `ChannelKindSwitch`: Work channel / Discussion, with a `.hint` saying what each is; the team modal uses the same switch) and, for a work channel in a git project, Branch (`.field.mono`). Agents card: an "N added" pill on the title row (`accent` once 1 is picked), a search box, then the Chief of Staff's row first (`.pill.orchestrator` "Chief of Staff · Orchestrator" and a fixed `✓ Always in` chip in place of the toggle), then Members-modal rows (`.member-item`, 40px avatars, 16px apart), each with a `.btn.member-pick` toggle: `+ Add`, pressed `✓ Added` on `--accent-soft`. Rows never reorder when picked. There is no orchestrator picker: the Chief of Staff is every channel's orchestrator |
| Home | `HomePage.tsx`, `home.ts` (`.home-*`, `.ws-tag`, `.assistant-card`) | The rail's first item (`home`): an overview of every project. Nothing here creates things, since that needs a project. `--surface-muted` page, content up to 1180px. "Home" (`text-title`) over "Everything across your 2 projects" (`.home-lead`), then two columns (`.welcome-grid`: the rest and 260–320px). **Every row says which project it belongs to** with a `.ws-tag` on its second line: the 16px logo and the name (`.lead` when text follows it, then at most 200px). A DM has none. On the left white `.home-card`s 20px apart, each with a `.home-card-head` (`text-lead` title): **Needs you**: every unread Activity item, the same ones as the rail's badge, 5 at most, a red count, View all when there are more; with nothing waiting there is no card, only a green `.home-clear` banner, "You're all caught up." after a 20px `--grad-green` circle with a white `check` (`.home-clear-mark`), in `--success-soft` with a `--success-line` border and `--success-ink` text. **Stats**: the only card that follows the period, so the switch is in its head: a `.seg` as a radio group (Weekly, Monthly, All time; Tab reaches the picked one, the arrow keys, Home and End change it; remembered in the browser) with what it covers in words beside the title ("Last 7 days"). Three figures in a divided row (`.home-task-counts.home-counts-3`): Cost with the average per reply, Replies, Tasks finished; then "By channel" (`.home-sub`), the 5 costliest as `.cost-row` bars, archived ones say so, all DMs together as one "Direct messages" row. While another period loads the old figures stay, still labelled with theirs. **Open tasks**: a count per open column with its `.status-dot`, then 5 tasks, Review first, then by priority; a click opens that task on the Tasks board. Show all N opens the rest in place, and `.home-boards` under them links to each project's board with its count, which opens the Tasks page filtered to that project: no link goes to a page that shows less than it says. **Team**: every agent, with "2 working · 3 idle · 1 on vacation" beside the title; working first, then idle by last reply, then vacation. Each `.team-row` is a `.home-row`: avatar (a yellow `--warn` dot while working), name · first sentence of the description, one line under it, and a 24px `.pill.lg.team-status` on the right: yellow (`warn`) "Working 4m", green (`success`) Idle ("In 2 channels · last replied Sep 28"), or grey "🌴 On vacation" (the palm at 16px, `.team-status-emoji`; name and avatar faded). One agent can work in several channels at once, each on its own branch and worktree: then its pill says "Working on 2 tasks" and `.team-jobs` lists each job under it, indented behind a `--warn-line` left rule, as project, `#channel`, a mono `.team-branch` chip and the last line it wrote (`.job-line`: short of room the project's name is cut first, and the last line goes under the rest), with its own time; a click opens that channel. Rows are `.home-row` (12px padding, `--line-soft` between, `--surface-muted` on hover). What couldn't load says so with a Try again `.link-btn`, never as zeros. The title and the Chief of Staff card stay put; only the left column scrolls (`.is-home`; on one column the whole page scrolls). First-time setup takes place in the Chief of Staff chat. On the right the Chief of Staff card: its whole portrait in a `.portrait-frame`, name, an `Admin` pill and a Change `.link-btn` on the right, what it does, and a full-width 40px Message button. Change (and Set as Chief of Staff in any agent's menu) opens `AdminModal.tsx` (520px): Change Chief of Staff lists every other agent as `.admin-pick` radio rows (ones that can't be Chief of Staff are dimmed, with the reason); Set as Chief of Staff skips the list and asks "Make X the Chief of Staff?". Both show `.admin-note` (`--warn-soft`): the old Chief of Staff leaves every channel, the new one joins them all, messages stay; plus a line when the new Chief of Staff can normally write. Buttons: Cancel and a primary "Make X Chief of Staff"; errors (say, an agent still working) show in the modal. Columns are switched by a container query on the page's own width (under 860px: one column, the Chief of Staff card last, its avatar instead of the portrait) |
| Skeleton | `Skeleton.tsx` (`.skel`, `.skel.on-dark`) | `<Skeleton w h shape>` is one shimmer block (`shape` round / md / lg; `dark` for the purple frame). `SkelLines`, `SkelAvatarRow`, `SkelMessage(s)`, `SkelCard` build common shapes. Wrap them in one `SkelBox` (`role="status"`, says "Loading…" once); the blocks themselves are `aria-hidden`. Reuse the real layout classes (`.task-card`, `.act-card`, `.msg-row`, `.card`) so the skeleton is the exact size of what replaces it |
| Tab mark | `TabMark.tsx` (`.tab-mark.line`, `.tab-mark.pill`) | The picked tab's underline or pill slides to the new tab (a shared `layoutId`). Render it inside the picked tab only. Used by `.tab`, `.act-tab` and `.task-tab`. The rail and `.new-agent-tab` don't use it: see Small things under Motion |
| Chief of Staff, archive and cleanup (stage 39) | `.app-badge`, `.archived-bar`, `CleanupCard.tsx` (`.cleanup-card`, `.cleanup-row`) | The Chief of Staff's DM is pinned first in Direct messages with an `admin` `.app-badge` (the same badge on its Agents card and profile). The sidebar's sections are described under Sidebar (stage 47). **Archived channels leave the UI for good** (stage 47): no Archived row or list and no Unarchive; their data (history, summaries, cost, the learning review) and the archive endpoints stay. An archived channel's header gets an `archive` `Archived` `.pill.framed` (a discussion gets a plain `Discussion` one), and the message box is replaced by `.archived-bar` (`--surface-muted`, `--line` border, `--r-md`, at the composer's margins): the `archive` icon and "This channel is archived, so it's read-only." with no button: an archived channel opened from an old link or search stays read-only. The archive confirmation (and the cleanup's) says the channel and its card leave the sidebar and the board for good, and that the history is kept, read-only. The cleanup reminder is the Chief of Staff's own message in its DM, "You have N inactive channels. Want to clean them up?", with `.cleanup-card` under it: a primary `.btn.small` `archive` Clean up all and a `.btn.small` Take a look (no decline or close); once cleaned up the text says what happened and the card is one `refresh` Undo. Take a look opens a 560px modal of `.cleanup-row`s: name, "Last activity <date>", a `.pill.success` Merged or a grey `.pill` Not merged, and a Clean up `.btn.small` (a disabled `✓ Cleaned up` after). The Details About tab shows the orchestrator as the Chief of Staff's avatar, name and `Admin · Orchestrator` pill, read-only; a discussion's Branch card instead says it has no card or branch, with a Make this a task `.btn` |
| Tasks page (stage 47) | `TaskPage.tsx`, `TaskBoard.tsx`, `TaskList.tsx`, `TaskDetail.tsx`, `tasks.ts`, `WsTag.tsx` (`.task-project-select`, `.ws-tag.task-card-project`, `.ws-tag.task-row-project`) | One board with every project's tasks (`GET /api/tasks?all=1`: open and done, not archived); nothing switches project. The title's line says "All N projects · 8 tasks", or the filtered project's logo and name. Beside New task, a Project filter (`Select`, `.task-project-select`: 220px, 40px tall, `--r-lg`, like New task), "All projects" first, remembered in this browser (`agent-chat.taskProject`); a filter for a removed project falls back to All projects. A project's ⋯ → Open board and Home's board links open it filtered (`openProjectBoard`); a task link (`openTask`) opens the task, clearing a filter that would hide it. Every card shows its project under its title (`WsTag`, the `.ws-tag` Home uses, 13px), and every list row after its title (it gives way first). Cards drag as before; with several projects in a column a drop lands exactly where it was dropped among all of them (`acrossProjects` on the move). The detail panel's first field is Project: the task's own `.ws-tag`, read-only; for a new task a `Select` filled in from the filter, else the last project a task was created in (`lastProject.ts`, `agent-chat.lastTaskProject`), else the first. Its Branch field and View changes follow the task's own project. A channel's header shows its task's title in every project |
| Task cards (stage 39) | `TaskBits.tsx` `TaskWork`, `WaitingFlag`; `.task-check` | A card shows who works on it as its channel's members (the Chief of Staff left out; faded until they run, "working…" while they do). "Waiting on you" replaces the assignee: a `.pill.warn` with your 14px avatar, since it needs you now; the detail panel has a `.task-check` checkbox (`--accent`) for it where the Assignee select was, and Archive (`.btn`, `archive` icon) beside Delete. The list view's column is "Agents" |
| Icons | `Icon.tsx` | `<Icon name size filled stroke />`. `chats` is drawn by its own file but still comes through `Icon`. The rail has no project logo (stage 47); its icons are one set: `home`, `chats`, `users` (one person and half of a second one behind), `task` (a rounded square with a check) and `bell`. They are closed shapes with soft corners, about 18 units tall, with a 1.6 line at 24px; picked, they are solid, and what's cut out of them (the check, the door) is a real hole, so the picked box shows through. The same icons mean the same things elsewhere at 12–18px with the 2px line: `task` on a task's links and buttons, `bell` for notifications. `gear` opens a settings modal (Project settings, Account settings), `sliders` is the General section inside one; `archive` (a box with a lid) is archiving; `shield` is the Chief of Staff badge; in the sidebar `hash` is `#general` and `branch` a work channel |

(`.hint` is the small grey text under a form field; the message box is `.hint-box`.)

**Our classes beat Tailwind utilities.** `theme.css` and `index.css` are not in a Tailwind layer, so a utility can't
override a property the class sets (`.pill` + `text-danger` stays grey). Add a variant instead. The one exception is
`.link-btn`, which sits in `@layer components` so a text colour utility can recolour it.

### Agent work

The status bar sits above the composer. Its disclosure shows stacked avatars, a count of agents working, and a count waiting for the user. Expanded rows show the assignment and latest action, and open Activity. The row Stop action applies to that worker. The header retains Stop all. A quick answer in a direct chat uses typing dots. Reduced motion makes the status spinner static.

Activity opens in a 360px pane beside chat, and over it below 840px of chat width. Its header shows the agent, task, elapsed time, and available stop action. The scrollable timeline uses the shared tool rows for commands and output. It follows new steps until the user scrolls up, stays open when the turn finishes, and can reopen from a finished reply. Closing restores focus to the control that opened it.

Team view shares the right pane with Activity. The graph connects you, the Chief of Staff and the agents in the current round. A solid line shows work underway, a dashed line shows a queued dependency, and the row says when an agent stops or needs you. Handoff and return indicators move on live events. Opening the map or reconnecting shows current status without replaying earlier motion. Selecting a node opens that agent’s Activity.

Changes uses the same diff colors as Code changes. The first recorded file starts expanded. The panel says when changes are shortened or could not be attributed, and a Git channel links to its full Code changes view. Plain projects can show per-agent changes without a branch.

### First-run setup

Welcome leads to Meet your Chief of Staff. The app checks provider availability in the background and shows a sign-in or installation action for each setup problem. The form uses the shared text controls, provider logos and cards, and confirms the selected provider with a real reply before creating the starter agents and My Workspace. Existing installations skip Welcome.

The Chief of Staff chat shows one setup card at a time for your name and avatar, starter agents, and a local project folder. The composer stays available. The step is saved as you progress, and typing “Call me …” answers the first card. The task, skills and memory hints appear in the relevant view and can be reset in Account settings.

### Project channels

Every project has a fixed #general above its other channels. It uses the project’s current files for read-only questions, planning and discussion. New work channels use the same slug for the channel and its branch, and link back to the project’s main conversation. Legacy discussion channels keep their existing history and can still become a task.

The archive confirmation says the channel and its card leave the sidebar and the board for good and that the history is kept, read-only, and calls out unmerged work or agents still running. An eligible session has a default-checked Learn from this session option. The review starts after archiving. Bulk cleanup shows how many selected channels can be reviewed.

Review cards appear in the Chief of Staff chat. Lessons start unselected and show the reason, target files and links to source messages. Keep selected applies the selected lessons. Keep none completes the review without editing guidance.

### Tooltip

One tooltip for the whole app. Give any element the text, and nothing else is needed:

```tsx
<button className="icon-btn" data-tip="Close" aria-label="Close"><Icon name="x" size={16} /></button>
```

- **When**: every icon button, always with an `aria-label` too (the tooltip isn't the name). Also a control that needs a
  word more, a disabled button that says why it's off (add the same text as `aria-description`, since it can't be
  focused), and a name or path that may be cut. Never for something the user must read.
- **Text**: what it does, in one to four words, no full stop ("Close", "Bold (⌘B)"). Over 40 characters or on more than
  one line it counts as a sentence and is set like one. `\n` starts a new line.
- **Side**: above, or the other side when there's no room. `data-tip-side` (`top`, `bottom`, `left`, `right`) asks for
  another: `right` in the rail and for the rows of a menu, so it doesn't cover the next one.
- **Look**: 13px, bold (400 for a sentence), 6×10px padding, `--r-md`, 280px at most, then it wraps. 6px from its
  button, 8px from the window's edges, above everything (z-index 80).
- **Light or dark goes by the surface, not the theme.** A button on a light surface gets a light tooltip, one on a dark
  surface a dark one. `tooltip.tsx` measures it: it reads what is painted under the middle of the button (not the
  button's own background), nearest first until something is solid, mixing see-through layers and averaging gradients.
  A picture counts too: a button laid over a photo, portrait or avatar goes by the part of the picture under it. It is dark when white text
  would read better on it than black. So it's right on the frame, the page, menus, modals, the image viewer and
  pictures in every theme, and a new theme lists nothing. Two limits: a picture from another site can't be read (what it
  sits on counts instead), and neither can one with `pointer-events: none`.
  - Light: white, `--tip-light-ink` text (17:1), a dark hairline and a soft shadow (`--tip-light-shadow`), so it stands
    out on white.
  - Dark: the surface's own hue at one fixed lightness (plum on the Slack sidebar, grey in dark), white text (over 10:1), a light
    hairline and a deeper shadow (`--tip-dark-shadow`), so it stands out on a dark sidebar or page.
- **Behaviour**: it shows at once on hover, and when Tab or the arrow keys move the focus there (not when a closing menu
  or modal gives it back). A press, Esc or any other key hides it until the pointer comes back. It goes when its button
  scrolls away, is removed or is covered. It stays quiet on a button whose popover is open (`aria-haspopup` with
  `aria-expanded`), behind an open `role="menu"`, and when it would only repeat text that isn't cut. Give a new popover
  those attributes and it works. Touch shows none.
- **Motion**: it fades in with a 4px move over `--dur-fast`, and closes at once, like menus. From one button straight to
  the next it just moves. Reduced motion keeps the fade.
- A `title` in content we don't write (a link in an agent's markdown) turns into one of these when pointed at.

## States

| State | Looks like |
| --- | --- |
| Hover | Row and plain button: `--surface-muted` background. Card: `--accent-bright` border + `--shadow-card`. Icon button: `--surface-hover` + `--ink`. Primary: `--grad-primary-hover` |
| Focus | 2px `--accent` outline, 1px offset (inputs: `--accent` border + `--focus-glow`) |
| Picked | `--accent` border + `--ring` + `--grad-picked` background |
| Disabled | 50% opacity, default cursor; no hover change. A button busy with what it was pressed for ("Saving…") looks the same with `aria-disabled` instead of `disabled`, and its handler ignores another press: `disabled` drops the keyboard focus, so a dialog it opens can't give it back |
| Loading | A skeleton (`Skeleton.tsx`): grey shimmer blocks shaped like what will load, or "…" for a single figure; never a layout jump when it loads. Never an empty state ("No tasks", "This is the very beginning…") before the data is in: the stores say when it is (`useStore` `loaded` and `loadedMsgs`, `useTasks` `loaded`, `useActivity` `loaded`) |
| Done | Green (`--success`) mark or pill; done text goes `--ink-muted` |

## Motion

Subtle and quick, like Linear or Slack: motion confirms what happened or shows where something went, and never makes
you wait. Tokens are on `:root` (`--dur-fast` 120ms, `--dur-base` 180ms, `--dur-slow` 240ms, `--ease-out`, `--ease-in`)
and mirrored in `web/src/motion.ts` for the motion library.

| What | How |
| --- | --- |
| Hover, press | Colours, borders and shadows ease over `--dur-fast`: add a new control to the shared `transition` list at the top of `theme.css` instead of writing its own. Buttons press to `scale(.96)`, cards to `.985`; a pickable card lifts 1px on hover. The rail's icons and your photo grow a little on hover, and press to `.94` like the project logo. What shows only on hover (a row's `⋯`, a sidebar section's +, a template's Create) fades in |
| Theme | Switching is instant. `setTheme` turns transitions off while the colours change, so no control fades behind the page |
| Menus, popovers | Open with a small grow from their anchor side (`pop-in`, `pop-in-up`, `pop-in-down`, `--dur-base`), or from the other side when they flip for lack of room, and close at once. The banners at the top do the same (`--dur-slow`). They use the `scale` / `translate` properties so their own `transform` stays |
| Modals | `<Modal>` fades its backdrop and scales the box in (`modal`, `--dur-slow`) and out. Render it inside `<AnimatePresence>` with a `key` so it can animate out |
| Side panels | The file viewer slides in from the right (`slideRight`); the task detail panel grows from the right edge so the board makes room smoothly |
| Pages | Side-by-side views (Home, Chat, Tasks, Activity, Agents) fade and lift 6px. A full page (Create agent, Edit agent) slides in from the right while fading in, over the view, which stays put and fades out; going back it slides out to the right and fades (`stage` in `motion.ts`, 300ms). Use this for any new full page |
| Lists | Rows that arrive while you watch (a new message, an activity item, a task) slide up 4–6px and fade in; the history already there when a page opens doesn't. Rows that move (a task dropped in another column, a filter) glide to their place (`layout`, `spring`). A list's first load staggers 30ms per row, for the first 8 only. The "Your agents" row on the Agents home has no card motion at all (no stagger, no reorder glide); it just comes in with the page's fade |
| Small things | Unread badges grow in from `scale(.8)` when their count changes, with no overshoot. Marks slide along a row of tabs. In the rail and in side lists of tabs (`.new-agent-tab`: the settings modals, Create agent) nothing moves between items: the picked item's box fades in over `--dur-fast` as the old one fades out. The rail's picked icon is also filled. A settings section fades in when it's picked. Sidebar sections fold open and shut; their chevron turns. |
| Loops | Only the ones that show work in progress: the skeleton shimmer, typing dots, "thinking…", the spinner, the portrait generating |

Nothing takes longer than 300ms except those loops and the highlight on a message you jumped to, which fades for 1.2s so you can find it. Under `prefers-reduced-motion` movement stops: `MotionConfig
reducedMotion="user"` keeps only fades, and the CSS turns off shimmers, presses and slides.

## Layout

- Two columns on the left: the rail (72px), straight on the window's `--app-grad`, and the sidebar. The sidebar and the
  page share one panel (`.app-stage`): `--r-lg` corners and a hairline light border, 6px from the window's right and
  bottom edges. Views without a sidebar fill the same panel.
- Page content: `max-width:1180px`, 32px side padding (16px under 640px); the agent pages are 1400px with 24px.
- Form fields are sized to what goes in them, not stretched to the row: in the agent form Language is 240px (down to 180px so Reply length still fits beside it), Tone 320px, Model 280px, Max $ per turn 160px, and Reply length a `.seg.wide`. Reading pages 920px.
- Modals: 480px (small), 520px (discard question), 640px (form), 960px (settings), 1120px (wide); never wider than the window minus 32px.
  The box has 20–24px padding; the footer with the buttons sticks to the bottom.
- Only the list that overflows scrolls. Headers, toolbars and footers stay put.
- Everything works at 1024px wide. Check 1600px too.
- Spacing steps: 4, 6, 8, 10, 12, 16, 20, 24, 32px.

## Checking a UI change

1. `npx tsc` and the web tests pass. `web/test/design.test.ts` fails on a raw hex colour outside the theme blocks, a
   fixed white on the frame, a theme overriding a token that doesn't exist, a `text-[Npx]`, a weight that isn't loaded, a `react-icons` import, a `title` on an HTML
   element, or an icon button without `data-tip` and `aria-label`.
2. Screenshot the screens you touched at 1024px and 1600px, before and after, and once in each theme.
3. Use it with the keyboard only: Tab reaches everything, the focus ring shows, Esc closes.
4. If you added a token, class or variant, add it to this file.
