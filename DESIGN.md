# Design

How the app's UI is built and the rules to follow when you add or change it. Read this before designing or changing
any UI. If something you need isn't covered here, add it here in the same change.

## How styling works

- **Tailwind is for layout**: flex, grid, gap, padding, margin, width, overflow, position. Its colour, radius and
  size utilities only come from our tokens (`text-ink-muted`, `bg-surface-muted`, `border-line`, `rounded-md`,
  `text-ui`), set up in the `@theme` blocks of `index.css`.
- **Looks come from our own CSS classes** in `web/src/theme.css` (app-wide pieces) and `web/src/index.css` (page
  pieces and the `@theme` type scale).
- **Every colour, radius and shadow is a token** on `:root` in `theme.css`.
- No shadcn or any other component library.

## Rules

1. **No raw colours.** Use a token: `var(--ink-muted)` in CSS, `text-ink-muted` in a class list. Need a new colour? Add a token here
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
| `--white` | gray-0 | Text and icons on a dark or coloured background |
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

The purple frame (rail, sidebar, top bar) has its own gradients (`--app-grad`, `--rail-grad`, `--sb-grad`,
`--top-bg`), plus white at set alphas for hovers on it. The Activity list and the Assistant card use
purple-50 to purple-300.

### Colours

Each colour has a strong value, a `-soft` background (pills, picked rows), a `-line` border and an `-ink` text colour
for text on the soft background.

| Family | Tokens | Use |
| --- | --- | --- |
| Accent (purple) | `--accent` #7A3E85, `--accent-hover` #6A2F75, `--accent-soft` #F5EEF7, `--accent-line` #DCC7E1, `--accent-ink` #6A2F75 | Links, picked state, focus ring, tabs, mentions |
| Accent bright | `--accent-bright` #9333EA, `--accent-bright-soft` #F3E8FD | Hover only: a card's border, a link-like label, the "New agent" card. Saturated so the hover reads at a glance |
| Info | `--info-soft` #FAF6FB (with `--accent-line`) | Tip and hint boxes |
| Primary (teal) | `--primary` #0B7D65, drawn with `--grad-primary` | Primary button and Send only. Teal is used nowhere else |
| Success (green) | `--success` #0E7A56, `--success-soft` #E5F4EC, `--success-faint` #F2F9F5, `--success-line` #C9E6D6, `--success-ink` #0C6A4A | Done, "added", a finished onboarding step |
| Online | `--green` #2BAC76 | The live dot, done status dot |
| Danger (red) | `--danger` #D2335F, `--danger-soft` #FCEDF2, `--danger-line` #F2C2D1, `--danger-ink` #A1183F | Delete, errors, unread badges, inline code |
| Warn (amber) | `--warn` #E8912D, `--warn-soft` #FFF1DB, `--warn-faint` #FFF9F0, `--warn-line` #F3D29A, `--warn-ink` #8A4B00 | Only "needs you now": an approval waiting, cost near its cap, a memory warning, the In progress status |
| Yellow | `--yellow` #ECB22E | The In progress status dot and usage bar only |
| Highlight | `--highlight` #FFF9E0, `--highlight-flash` #FFE58A | A message opened from a link, briefly |
| Backdrop | `--backdrop` | Behind a modal |

### Gradients

Gradients are for brand surfaces, the primary button, picked states, headers, bars and empty states. Never behind
body text in a list, never inside dense lists. White text goes only on `--grad-primary`, `--grad-green`, `--grad-item` and
`--grad-brand` (each stop passes AA, 4.5:1).

| Token | Use |
| --- | --- |
| `--grad-primary` / `--grad-primary-hover` | Primary button and Send (teal-green) |
| `--grad-green` / `--grad-green-hover` | Green. The "+ Create" button on expert and team cards (with `--shadow-green`); white text |
| `--grad-item` | Purple. Selected sidebar item, selected side tab (create agent page), the picked `.seg` button |
| `--grad-accent` | Purple. Progress, cost and usage bars; no text on it |
| `--grad-warn` | A bar near its cap |
| `--grad-brand` | Big brand headers (Welcome hero); white text |
| `--grad-picked` | Background of a picked card: a faint purple wash (#FCFAFC → #F6EFF7), light enough that the card's text and the border carry the pick |
| `--grad-surface` | Empty states |
| `--assistant-grad` | The Assistant card |

The agent placeholder colours in `Avatar.tsx` and the colours people pick for workspaces are data, not UI colours.

### Radius

| Token | Value | Use |
| --- | --- | --- |
| `--r-sm` | 4px | Inputs, tags, inline code |
| `--r-md` | 8px | Buttons (`.btn`, `.btn.small`), cards, menus, rows in menus and lists, popovers |
| `--r-lg` | 12px | Modals, big cards, question card |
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

Weights: **400** for text, **700** for labels, buttons and emphasis, **900** for names and titles. These are the only
weights `index.html` loads from Google Fonts (plus 400 and 700 italic for italic text in messages); any other weight
is drawn with the nearest one, so don't write 500, 600 or 800.

## Shared pieces

| Piece | Where | Notes |
| --- | --- | --- |
| Buttons | `.btn`, `.btn.primary`, `.btn.danger`, `.btn.small` | |
| Icon buttons | `.icon-btn`, `.more-btn` | `.more-btn` is the `⋯` that shows on hover |
| Text buttons | `.link-btn`, `.link-btn.quiet` | `.quiet` keeps the text's own colour and weight and underlines on hover |
| Inputs | `.field`, `.field.mono`, `.search-field`, `.seg` | A `<select class="field">` draws its own 16px chevron 12px in from the right (36px right padding), not the browser's. A `.link-btn` with an icon underlines the icon and text together on hover. `.seg` is the segmented switch; `.seg.wide` gives each button 96px and the height of a `.field`, for a form row |
| Tabs | `.tab` (dialogs), `.task-tab`, `.act-tab` | `.task-tab` (Tasks' Board / List) is 36px tall, 15px text, a 20px icon: Board is `kanban`, like Notion's: an irregular grid of solid cards, three top-aligned columns of 2, 3 and 1 (the same whether picked or not); List is `rows`. In the list view task rows are 48px tall and each status row's add button is a purple 20px `plus` (`.icon-btn.task-add`, 32px, `--accent-soft` on hover). Beside them, New task is a bigger primary button (`.btn.task-new`, 40px tall, 15px text) |
| Pill | `.pill` + `accent` / `success` / `danger` / `warn` / `dark` | Grey by default. `.solid.danger` is white on red. `.framed` adds a border and 13px text (header chips); `.framed.warn` / `.framed.danger` colour the border too. `.square` is a 4px-corner tag. `.lg` is the 24px status pill. `.num` lines up figures. `.link` is a clickable framed pill |
| Card | `.card`, `.card.lg`, `.card.pickable` | On the Agents page, an expert card's `+ Create` (`.tpl-create`, a small button filled with `--grad-green`) shows only on hover or focus and does what a click on the card does. `.pickable`: hover bright purple, focus ring, picked with `aria-checked="true"` or `data-picked="true"`, off with `data-off="true"`. Page classes (`.tpl-small`, `.imp-card`, `.agent-card`, …) add only size and inside layout |
| Hint box | `.hint-box` | Light blue box with a message (tips, "how this works") |
| Empty | `.empty` with `.empty-title` and `.empty-text` | Dashed box for "nothing here yet" |
| Banner | `.notify-banner` | Top of the screen; `.warn` only for things that need you |
| Modal | `<Modal>` and `<ModalHead>` in `components/Modal.tsx` | Backdrop, box, Esc and a click on the backdrop close it, focus stays inside and goes back where it was. `busy` blocks closing; `top` puts a confirm above another modal. Size the box with `className` (`w-[480px]` small, 520–680 forms, 1120px wide). Creating and editing an agent are pages, not modals (see Agent pages) |
| Expert cards | `AgentsPage.tsx` `Templates`, the create page's Templates tab | Each template's face is `TemplateFace` (in `Avatar.tsx`): a head crop of the portrait it starts with, picked from its id. On the Agents page's Explore cards it is 64px (`size="medium"`), centred beside the name and category. On the create page's Templates tab the search box is 360px wide and each card (`.tpl-small`) has the face large (88px, `TemplateFace size="large"`) in its own left column, with the name, description and tags stacked on the right (`.tpl-small-body`). Teams (chip, cards, the create page's link to them) are hidden until `showTeams` is passed |
| Create agent page | `NewAgentPage.tsx` | Side tabs are where you start: From scratch, Templates, Import. A picked template opens its form inside the Templates tab (still highlighted), titled with the template's name and nothing under it; there ← Back goes back to the template grid (the form keeps its edits), and the card shows an `Editing` pill. Each start keeps its own form, so switching tabs loses nothing |
| Menus | `menu.tsx` (`.ctx-menu`) | Right-click and `⋯` menus; the active row is `--accent-soft` with `--accent-ink` text. Popovers: `.ws-menu`, `.mode-pop`, `.link-box`, `.emoji-picker` |
| Chat | `.msg-row`, `.tool-row`, `.approval-card`, `.qc` (questions with options), `.ask-card` (a PM's plain question, same look as `.qc`), `.live-bubble`, `.queue-strip`, `.file-card`, `.route-chip` | |
| Progress updates | `.update-plan`, `.update-done`, `.tool-group`, `.tool-note` | An agent's plan (`post_update` kind plan) reads as its own text, the steps as a normal markdown list. A step done (`.update-done`) is one line after a `check-circle` icon (14px, `--success`). Text the agent wrote between tool calls is folded into the tools row next to it (`.tool-group`, "Read 1 file, ran 3 commands"): its "Show details" label (`.tool-group-more`, `--ink-faint`, shown on hover, focus or when open) expands to every call and the folded text (`.tool-note`, `--ink-muted`) in order. Only the text before the first call and after the last one stays in the chat |
| Avatars | `Avatar.tsx`, `ProviderLogo.tsx` | An agent's photo is, by default, a head crop of its portrait (`avatar: 'portrait'`, `.portrait-face`). An uploaded image replaces it; removing the image shows the initial on a colour picked from the name (`PLACEHOLDER_COLORS`, not editable) |
| Agent form | `AgentForm.tsx` | Identity is `.identity-row`: name and description on the left, a 128px profile photo (1px `--line` border) under an "Avatar" label (`.identity-photo-label`, like the other field labels) on the right with Upload photo, then Use default / Remove photo (`.link-btn`s) centred under it (like Slack). Use default (shown whenever the photo isn't already the portrait crop, i.e. an upload is pending or saved, or the avatar is a legacy emoji) switches back to a head crop of whichever portrait is picked in the panel, or the initial when that's "None"; Remove photo (shown whenever something other than the initial is showing) forces the plain initial regardless of the portrait pick. Section headings (`.agent-section > h3`) are `--ink-faint`; sections are 28px apart. Description is a 4-row box, Instructions (stored as `persona`) a 16-row box (the main prompt) with a `maximize` `.icon-btn` on its label row that opens it in a 1120px, 90vh modal (`.expand-modal`, `top`): a ← `arrow-left` Back button before the title instead of ×, since it's a step inside the form, one big `.expand-field`, and a character count and Done in `.expand-foot`; Language and Reply length share a row. Permissions' Ask before running and Disallowed tools are 4-row `.field.mono` boxes. Add skill keeps its label while the Finder picker is open (it's only disabled). Every engine but Minds gets a Skills section (`SkillsField.tsx`): the picked folders in `.skill-list`, one `.skill-row` each (a `file-text` icon for one skill or `folder` for a folder of skills with a `.pill.square` count, its description or skill names, the path in `.skill-path`, and an × to remove), then an `Add skill folder…` `.btn` that opens the Finder picker with hidden folders shown. Model is a `<select>` whose first option is Auto (the engine's default), then the engine's models (`CLAUDE_MODELS`, or the CLI's probed list), plus a stored model not in the list. "Runs on" is `.engine-grid`, a 2×2 grid of radio cards (`.card.pickable.engine-card`). On both agent pages, `PortraitPanel.tsx` (`.portrait-panel`) is a white card to the right of the form that stays in view while the form scrolls (sticky): the whole full-body portrait from `web/src/images/portraits` at the card's full width, never cropped, in a 2:3 frame (`.portrait-frame`, so None keeps the size). The image's bottom 15% fades to white. Under it, in the same card, `.portrait-nav` is a white pill in its own centred row (‹ n of N › | Select, Select at `text-ui`). On the image, `.portrait-tools` sit in the top-right corner, two `.portrait-tool`s stacked: a 40px white circle (`--line-strong` border) with the icon and the label under it, outside the circle (12px regular, a white halo so it reads over the image); on hover the circle's border and the icon and label turn purple. Select opens a 640px modal (`PortraitPicker`, "Choose a character") with every portrait as a 2:3 `.card.pickable.portrait-option` in `.portrait-grid`, None first; the current one is picked (with a check), and a click picks and closes. The tools are `sparkle` Generate (Codex draws a brand-new portrait from `server/src/portraitTraits.ts`, one keyword per slot mixed PFP-style, plus two built-ins as style references) and `dice` Random, which jumps to a random other portrait. While Codex works (1–2 min) the image dims under a `.spinner` and "Generating a new portrait…" with a seconds count, on a small white card (`.portrait-busy`), Generate becomes a `stop` Stop, and the form stays editable; an error shows under the image with Try again. Generated portraits are saved to `<data>/portraits` (synced) and come after the built-ins in ‹ ›. Without Codex, Generate opens `CodexSetupModal.tsx`: two numbered steps (`.codex-steps`; the current step's mark is `--accent`, a done one a check on `--accent-soft`), Install Codex (the server runs `brew install codex`, or npm without Homebrew) and Sign in (runs `codex login`, which opens the browser; the modal polls until it's done), each with its command in a `.copy-code` to copy, then a primary Generate portrait that carries on. It is the biggest thing on the page: 260–380px wide (34% of the page, less on a short window so it and the button under it always fit), and the form column takes what's left. Hidden under 900px. On the edit page a new pick already counts as unsaved (Save changes turns on, like any other field) and is saved with the rest of the form |
| Drag to reorder | `.drop-line`, `.drop-line.on-dark` | Task board cards and the sidebar's Channels, Starred and My Agents rows drag with native drag events (mouse only). The row being dragged goes to 40% opacity (`.task-card.dragging`, `.sb-row.dragging`); a 3px pill line shows where it lands: `--accent` on light surfaces, `.on-dark` (`--sb-text-strong`, inset 16px) on the purple sidebar, where `--accent` doesn't show. The Assistant's row and task channels don't drag |
| Details modal | `DetailsModal.tsx`, `.details-body`, `.details-stack`, `.details-card`, `.details-card.rows`, `.details-row` | Like Slack's: the tabs sit on white, the body is `--surface-muted` with each section in its own white card (1px `--line`, `--r-lg`, `--shadow-rest`, 16×20px padding, 16px apart). A `.rows` card holds clickable rows split by `--line` (Manage members, Clear history, Delete…); a delete row is `text-danger`. Panels shown in it (`LimitsForm`, `FolderField`, `SummaryPanel`, `UsagePanel`) are each one `.details-card`. A channel's settings only: a DM's are the Edit agent page. Closing or Manage members with unsaved edits swaps a discard question (`.discard-overlay`, `.discard-card`) in over the same box, since it's already a modal |
| Agent pages | `NewAgentPage.tsx`, `EditAgentPage.tsx` (`.agent-editor`) | Creating an agent (Add agent, New agent, a template's + Create) and a DM's settings (Details, Edit settings, Edit on the agent's page) are pages, not modals: they replace the view and hide the sidebar, keeping the rail and top bar. `--surface-muted` background; content capped at 1400px with 24px side padding (16px under 640px), never stretched to the window. Above the head, "← Back" (`.link-btn.agent-editor-back`, purple, 15px text, 16px `arrow-left`). Head (`.agent-editor-head`): the `text-title` title (the edit page adds the avatar, the engine pill and View page on the right). The create page's title is "Create new agent" on From scratch. Body (`.agent-editor-body`): the create page's side tabs (184px, sticky, 16px side padding), the content, then the right column (`.agent-editor-side`, sticky): the portrait card with a full-width 44px Create / Save changes 20px under it (no Cancel: Back does that) (the create form's `.form-actions` is portalled there through `AgentForm`'s `actionsIn`). Under 900px the portrait hides and the button becomes a sticky row at the bottom of the window. The content sits straight on the page background, with no card or border behind the fields (`.agent-editor-card` only sizes the column, with 120px under it); the Import tab's action row (`.agent-editor-foot`) sticks to the window's bottom on `--surface-muted`, with only a right-aligned Import button sized like Create (44px tall, at least 200px wide; no Cancel). Its toolbar's Select all and Clear are `text-ui` `.link-btn`s, 16px apart. Import cards can be picked several at once, so their mark (`.imp-check`) is a 20px square with `--r-sm` corners, like a checkbox, never a circle. The edit page's content is About / Memory tabs; there its `.details-card` sections lose their card too and are split by a 1px `--line` instead, except the Clear history / Delete list (`.details-card.rows`), which stays a white card Back, View page and leaving from the rail, top bar (back, forward, search) or workspace bar all go through `useLeaveGuard`: with unsaved edits they open `DiscardChangesModal` on top of the page |
| Discard changes modal | `DiscardChangesModal.tsx` | A `top` `<Modal>`, 520px, roomy (28px padding, 32px above the buttons): the `text-title` question "Discard your unsaved changes?", a muted line saying the edits will be lost, then Continue Editing (`.btn`, focused) and Discard Changes (`.btn.danger`). Esc, × and the backdrop mean Continue Editing |
| Members modal | `MembersModal.tsx` (`.add-member-row`, `.member-item`) | The only place to add or remove a channel's agents, opened from the header's member count or Details' "Manage members (n)". The "Add agents" row at the top is `--accent` text with an `--accent-soft` + icon; a click turns it into a `.search-field`. Typing swaps the member list for every matching agent (name or description, never the Assistant): not added yet first, with `+ Add` (`.btn.small`); already in dimmed (`.member-item.added`) with a disabled `✓ Added`. Esc or × closes the search. Each member's always-visible `⋯` has View details and a red Remove from channel. Removing the orchestrator asks who takes over, inside the modal. The orchestrator tag is `.pill.orchestrator`: white on `--grad-accent` |
| Icons | `Icon.tsx` | `<Icon name size filled stroke />`. `chats` and `task-list` are drawn by their own files but still come through `Icon` |

(`.hint` is the small grey text under a form field; the message box is `.hint-box`.)

**Our classes beat Tailwind utilities.** `theme.css` and `index.css` are not in a Tailwind layer, so a utility can't
override a property the class sets (`.pill` + `text-danger` stays grey). Add a variant instead. The one exception is
`.link-btn`, which sits in `@layer components` so a text colour utility can recolour it.

## States

| State | Looks like |
| --- | --- |
| Hover | Row and plain button: `--surface-muted` background. Card: `--accent-bright` border + `--shadow-card`. Icon button: `--surface-hover` + `--ink`. Primary: `--grad-primary-hover` |
| Focus | 2px `--accent` outline, 1px offset (inputs: `--accent` border + `--focus-glow`) |
| Picked | `--accent` border + `--ring` + `--grad-picked` background |
| Disabled | 50% opacity, default cursor; no hover change |
| Loading | A grey shimmer block the size of the value, or "…"; never a layout jump when it loads |
| Done | Green (`--success`) mark or pill; done text goes `--ink-muted` |

## Layout

- Page content: `max-width:1180px`, 32px side padding (16px under 640px); the agent pages are 1400px with 24px.
- Form fields are sized to what goes in them, not stretched to the row: in the agent form Language is 240px (down to 180px so Reply length still fits beside it), Tone 320px, Model 280px, Max $ per turn 160px, and Reply length a `.seg.wide`. Reading pages (Welcome) 920px.
- Modals: 480px (small), 520px (discard question), 640px (form), 1120px (wide); never wider than the window minus 32px.
  The box has 20–24px padding; the footer with the buttons sticks to the bottom.
- Only the list that overflows scrolls. Headers, toolbars and footers stay put.
- Everything works at 1024px wide. Check 1600px too.
- Spacing steps: 4, 6, 8, 10, 12, 16, 20, 24, 32px.

## Checking a UI change

1. `npx tsc` and the web tests pass. `web/test/design.test.ts` fails on a raw hex colour outside `:root`, a
   `text-[Npx]`, a weight that isn't loaded, or a `react-icons` import.
2. Screenshot the screens you touched at 1024px and 1600px, before and after.
3. Use it with the keyboard only: Tab reaches everything, the focus ring shows, Esc closes.
4. If you added a token, class or variant, add it to this file.
