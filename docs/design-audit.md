# Design audit (stage 34)

Every raw colour, off-scale font size, radius, shadow, font weight and inline style in the web app, with the file and
line and what it becomes. Targets are the tokens and pieces in [`design.md`](../design.md). Made on 2026-09-27 from
the code before the stage 34 changes (1072 items). Line numbers are from that commit (`e3592a4`).

How to read "becomes":
- `var(--token)`: the value is replaced by the token. A note like "(+2)" means the value moves by that much.
- `text-…`: the Tailwind size from the type scale in `design.md`.
- "keep: …": stays as it is, with the reason (a value known only at run time, or a glyph size).

## Visible changes

Most of the list keeps the look. These change it a little, and are done unless you say otherwise:

1. **6px corners become 8px** (sidebar rows, menu items, small buttons, fields in menus). 2/3/5px become 4px, 9/10px
   become 8px, 14px becomes 12px.
2. **Near-copies of a grey become one grey.** For example the row hover (#F8F8F8 → #F8F7F8), list separators
   (#EFEFEF, #EDEBED → #EBEBEB), and the pressed grey (#E8E8E8, #E6E6E6 → #EBEBEB). A few steps of 255; hard to
   see. 35 greys become two sets: 10 neutral and 8 purple (see `design.md`).
3. **Soft blues, greens, reds and ambers each become one.** The picked-card blue #F2F7FC becomes #EEF3FF (a touch
   deeper); the status pills and error boxes keep their hue.
4. **Font sizes off the scale move to the nearest step.** The welcome title 29 → 25px, modal titles 23 → 25px,
   the task title field 21 → 18px, the Assistant badge 10 → 12px and the tip badge 11 → 12px.
5. **The PM's question card loses its yellow**: it takes the white card look of the question card with options, with
   a grey "Waiting for you" pill. The approval card keeps its amber (it needs you now).
6. **Pills become one `.pill`**: sizes line up (12px, 1px 8px padding, round). `.chip` in headers and `.tpl-model`
   were 13px/4px corners; they become 12px pills (`.pill.square` keeps 4px corners where a tag looks better square).
7. **Italic text uses the real Lato italic** instead of a slanted copy.
8. **Rail and task-view icons** are redrawn in our line style (`Icon.tsx`) instead of Ionicons / Phosphor; same
   shapes, slightly thinner lines.

## Merges

| Today | Becomes |
| --- | --- |
| 9 modals, each with its own backdrop, box, title row, Esc handling | `<Modal>` (`components/Modal.tsx`) |
| `.chip`, `.task-chip`, `.cost-chip`, `.status-pill`, `.prio-badge`, `.ask-state`, `.qc-state`, `.imp-pill`, `.pack-tag`, `.tpl-model`, `.imp-chip`, `.qc-rec`, `.ask-tag` | `.pill` + `accent` / `success` / `danger` / `warn` / `dark` / `square` |
| `.tpl-small`, `.tpl-big`, `.import-source`, `.imp-card`, `.agent-card`, `.welcome-card`, `.stat-tile` | `.card` / `.card.pickable`; page classes keep only size and inside layout |
| `.tip-card`, `.agents-hint` | `.hint-box` |
| `.empty-hint` | `.empty`. `.act-empty` (an example list on the Activity page) and `.task-empty` (one line in a column) stay page pieces |
| `.sb-hint` | stays: it sits on the purple sidebar, so it's a frame piece |
| `react-icons` in `Rail.tsx`, `TaskPage.tsx`, `ActivityPage.tsx`, `ChatBubblesIcon.tsx` | `Icon.tsx` (`users`, `kanban`, `rows`, `clipboard`, `chats`, `bell` filled) |
| `.ask-card` yellow | `.qc`-style white card |

## Dead CSS

Classes no component uses today: `.folder-list`, `.folder-row`, `.me-btn`.

## Frame: rail, sidebar, top bar, banners (136)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:10 | `.rail-item` radius 8px | `var(--r-md)` |
| web/src/theme.css:11 | `.rail-item:hover` #fff | `var(--surface)` / --white |
| web/src/theme.css:12 | `.rail-item.active` #fff | `var(--surface)` / --white |
| web/src/theme.css:13 | `.rail-item .rail-icon` font-size 19px | `var(--text-heading)` (18, -1) |
| web/src/theme.css:13 | `.rail-item .rail-icon` radius 8px | `var(--r-md)` |
| web/src/theme.css:16 | `.ws-menu` #fff | `var(--surface)` / --white |
| web/src/theme.css:16 | `.ws-menu` radius 8px | `var(--r-md)` |
| web/src/theme.css:16 | `.ws-menu` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:17 | `.ws-menu-item` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:24 | `.sb-item` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:27 | `.sb-item.active, .sb-item.active:hover` #7A3E85 | `var(--brand)` |
| web/src/theme.css:27 | `.sb-item.active, .sb-item.active:hover` #fff | `var(--surface)` / --white |
| web/src/theme.css:28 | `.sb-section` font-size 16px | `var(--text-base)` |
| web/src/theme.css:28 | `.sb-section` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:29 | `.sb-section:hover, .sb-section:focus-wit` #fff | `var(--surface)` / --white |
| web/src/theme.css:33 | `.sb-section-action` radius 5px | `var(--r-sm)` (-1px) |
| web/src/theme.css:34 | `.sb-section-action:hover` #fff | `var(--surface)` / --white |
| web/src/theme.css:134 | `.search-input` #fff | `var(--surface)` / --white |
| web/src/theme.css:134 | `.search-input` font-size 16px | `var(--text-base)` |
| web/src/theme.css:134 | `.search-input` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:138 | `.search-input:focus` #fff | `var(--surface)` / --white |
| web/src/theme.css:140 | `.search-pop` #fff | `var(--surface)` / --white |
| web/src/theme.css:140 | `.search-pop` radius 8px | `var(--r-md)` |
| web/src/theme.css:140 | `.search-pop` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:143 | `.search-hit.active` #E8F1F8 | `var(--accent-soft)` |
| web/src/theme.css:143 | `.search-hit.active` shadow `inset 3px 0 0 var(--accent)` | keep: special (inset bar, ring on a dark frame) |
| web/src/theme.css:144 | `.approval-card` #E8912D | `var(--warn)` |
| web/src/theme.css:144 | `.approval-card` #FFF8EE | `var(--warn-faint)` |
| web/src/theme.css:144 | `.approval-card` radius 8px | `var(--r-md)` |
| web/src/theme.css:146 | `.approval-card pre` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:146 | `.approval-card pre` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:147 | `.approval-card code` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:153 | `.me-btn .msg-avatar` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:234 | `.rail-badge` #E01E5A | `var(--danger)` |
| web/src/theme.css:234 | `.rail-badge` #fff | `var(--surface)` / --white |
| web/src/theme.css:234 | `.rail-badge` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:234 | `.rail-badge` radius 9px | `var(--r-md)` (-1px) |
| web/src/theme.css:235 | `.sb-item.unread` #fff | `var(--surface)` / --white |
| web/src/theme.css:236 | `.sb-badge` #E01E5A | `var(--danger)` |
| web/src/theme.css:236 | `.sb-badge` #fff | `var(--surface)` / --white |
| web/src/theme.css:236 | `.sb-badge` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:236 | `.sb-badge` radius 9px | `var(--r-md)` (-1px) |
| web/src/theme.css:278 | `.ws-bar-item` radius 12px | `var(--r-lg)` |
| web/src/theme.css:279 | `.ws-bar-item > span, .ws-bar-item > img` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:281 | `.ws-bar-item.active` #fff | `var(--surface)` / --white |
| web/src/theme.css:281 | `.ws-bar-item.active` shadow `0 0 0 2px var(--top-bg), 0 0 0 4px #fff` | `var(--shadow-card)` |
| web/src/theme.css:282 | `.ws-bar-add` font-size 29px | `var(--text-title)` (25, -4) |
| web/src/theme.css:283 | `.ws-bar-add:hover` #fff | `var(--surface)` / --white |
| web/src/theme.css:284 | `.ws-bar-item:focus-visible, .rail-me:foc` #fff | `var(--surface)` / --white |
| web/src/theme.css:285 | `.rail-me` radius 8px | `var(--r-md)` |
| web/src/theme.css:286 | `.rail-me .msg-avatar` radius 8px | `var(--r-md)` |
| web/src/theme.css:287 | `.me-menu` #fff | `var(--surface)` / --white |
| web/src/theme.css:287 | `.me-menu` radius 8px | `var(--r-md)` |
| web/src/theme.css:287 | `.me-menu` shadow `0 8px 24px rgba(0,0,0,.25)` | `var(--shadow-pop)` |
| web/src/theme.css:306 | `.app-body` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:307 | `.app-body > main` #fff | `var(--surface)` / --white |
| web/src/theme.css:308 | `.top-nav` #fff | `var(--surface)` / --white |
| web/src/theme.css:309 | `.top-nav button` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:310 | `.top-nav button:hover:not(:disabled)` #fff | `var(--surface)` / --white |
| web/src/theme.css:352 | `.notify-banner` #fff | `var(--surface)` / --white |
| web/src/theme.css:352 | `.notify-banner` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:352 | `.notify-banner` radius 8px | `var(--r-md)` |
| web/src/theme.css:352 | `.notify-banner` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:354 | `.notify-banner.warn` #F2D675 | `var(--warn-line)` |
| web/src/theme.css:354 | `.notify-banner.warn` #E8A800 | `var(--warn)` |
| web/src/theme.css:354 | `.notify-banner.warn` #FFFCF0 | `var(--warn-faint)` |
| web/src/theme.css:415 | `.member-row` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:418 | `.member-row .member-remove:hover:not(:di` #E01E5A | `var(--danger)` |
| web/src/theme.css:418 | `.member-row .member-remove:hover:not(:di` #E01E5A | `var(--danger)` |
| web/src/theme.css:440 | `.sb-row > .more-btn` radius 4px | `var(--r-sm)` |
| web/src/theme.css:454 | `.mem-warn` #FEF6E4 | `var(--warn-faint)` |
| web/src/theme.css:454 | `.mem-warn` #7A4B00 | `var(--warn-ink)` |
| web/src/theme.css:454 | `.mem-warn` #F2D9A6 | `var(--warn-line)` |
| web/src/theme.css:454 | `.mem-warn` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:454 | `.mem-warn` radius 8px | `var(--r-md)` |
| web/src/theme.css:457 | `.mem-file` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:457 | `.mem-file` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:458 | `.mem-file > span:last-child` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:460 | `.mem-file.active` #E8F0F8 | `var(--accent-soft)` |
| web/src/theme.css:461 | `.mem-text` font-size 13px | `var(--text-xs)` |
| web/src/index.css:35 | `.search-field` #BBBABB | `var(--line-strong)` |
| web/src/index.css:35 | `.search-field` #fff | `var(--surface)` / --white |
| web/src/index.css:35 | `.search-field` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:36 | `.search-field:focus-within` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/index.css:37 | `.search-field input` font-size 15px | `var(--text-sm)` |
| web/src/index.css:172 | `.sb-hint` font-size 13px | `var(--text-xs)` |
| web/src/index.css:173 | `.sb-hint-btn` #fff | `var(--surface)` / --white |
| web/src/index.css:173 | `.sb-hint-btn` font-size 13px | `var(--text-xs)` |
| web/src/index.css:173 | `.sb-hint-btn` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:175 | `.sb-hint-btn:focus-visible` #fff | `var(--surface)` / --white |
| web/src/index.css:176 | `.app-badge` #fff | `var(--surface)` / --white |
| web/src/index.css:176 | `.app-badge` font-size 10px | `var(--text-2xs)` (12, +2) |
| web/src/index.css:176 | `.app-badge` radius 4px | `var(--r-sm)` |
| web/src/index.css:176 | `.app-badge` weight 800 | 900 (what the browser draws today) |
| web/src/index.css:177 | `.app-badge.light` #EEF3FF | `var(--accent-soft)` |
| web/src/index.css:177 | `.app-badge.light` #1B5C99 | `var(--accent-ink)` |
| web/src/index.css:177 | `.app-badge.light` #C9D8FF | `var(--accent-line)` |
| web/src/App.tsx:74 | style `gridTemplateRows: '46px 1fr', gridTemplateColumns:` | a class or Tailwind layout utility |
| web/src/App.tsx:77 | style `gridTemplateColumns: columns` | keep: runtime value |
| web/src/App.tsx:80 | style `left: 72 + sbWidth - 3` | keep: runtime value |
| web/src/components/LaptopBanners.tsx:34 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/LaptopBanners.tsx:61 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/Rail.tsx:41 | style `background: 'var(--rail-grad)'` | a class or Tailwind layout utility |
| web/src/components/Rail.tsx:48 | `text-[12px]` | `text-2xs` |
| web/src/components/Rail.tsx:85 | `text-[16px]` | `text-base` |
| web/src/components/Rail.tsx:87 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/Rail.tsx:88 | `text-[15px]` | `text-sm` |
| web/src/components/Rail.tsx:89 | `text-[15px]` | `text-sm` |
| web/src/components/Sidebar.tsx:51 | style `background: 'var(--green)'` | a class or Tailwind layout utility |
| web/src/components/Sidebar.tsx:82 | style `background: "var(--sb-grad)", color: "var(--sb-tex` | a class or Tailwind layout utility |
| web/src/components/Sidebar.tsx:83 | style `height: 49, borderBottom: '1px solid var(--sb-bord` | a class or Tailwind layout utility |
| web/src/components/Sidebar.tsx:98 | `text-[14px]` | `text-ui` |
| web/src/components/Sidebar.tsx:124 | `text-[14px]` | `text-ui` |
| web/src/components/TopBar.tsx:44 | style `gridColumn: '1 / -1', background: 'transparent'` | a class or Tailwind layout utility |
| web/src/components/TopBar.tsx:66 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TopBar.tsx:66 | `text-[14px]` | `text-ui` |
| web/src/components/TopBar.tsx:71 | `text-[14px]` | `text-ui` |
| web/src/components/TopBar.tsx:73 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TopBar.tsx:74 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TopBar.tsx:76 | `text-[15px]` | `text-sm` |
| web/src/components/WorkspaceAvatar.tsx:6 | style `width: size, height: size` | keep: runtime value |
| web/src/components/WorkspaceAvatar.tsx:9 | style `width: size, height: size, background: ws.color, f` | keep: runtime value |
| web/src/components/WorkspaceSwitcher.tsx:30 | `text-[18px]` | `text-heading` |
| web/src/components/WorkspaceSwitcher.tsx:40 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSwitcher.tsx:40 | `text-[15px]` | `text-sm` |
| web/src/components/WorkspaceSwitcher.tsx:40 | `text-[12px]` | `text-2xs` |
| web/src/components/WorkspaceSwitcher.tsx:41 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSwitcher.tsx:41 | `text-[13px]` | `text-xs` |
| web/src/components/WorkspaceSwitcher.tsx:45 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSwitcher.tsx:45 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSwitcher.tsx:46 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/WorkspaceSwitcher.tsx:48 | style `background: 'var(--hover-row)'` | class `bg-surface-muted` (+ text colour class) |
| web/src/components/WorkspaceSwitcher.tsx:48 | `text-[17px]` | `text-lead` |
| web/src/components/WorkspaceSwitcher.tsx:49 | `text-[15px]` | `text-sm` |
| web/src/components/WorkspaceSwitcher.tsx:53 | style `background: 'var(--hover-row)'` | class `bg-surface-muted` (+ text colour class) |
| web/src/components/WorkspaceSwitcher.tsx:54 | `text-[15px]` | `text-sm` |

## Chat: messages, composer, cards (241)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:38 | `.msg-row.cont .hover-time` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:40 | `.msg-avatar` #F2EFF2 | `var(--surface-hover)` |
| web/src/theme.css:40 | `.msg-avatar` font-size 23px | `var(--text-title)` (25, +2) |
| web/src/theme.css:40 | `.msg-avatar` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:41 | `.msg-time` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:43 | `.msg-body pre` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:43 | `.msg-body pre` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:44 | `.msg-body code:not(pre code)` #F8F8F8 | `var(--surface-muted)` |
| web/src/theme.css:44 | `.msg-body code:not(pre code)` #E0E0E0 | `var(--line)` |
| web/src/theme.css:44 | `.msg-body code:not(pre code)` #E01E5A | `var(--danger)` |
| web/src/theme.css:44 | `.msg-body code:not(pre code)` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:44 | `.msg-body code:not(pre code)` radius 3px | `var(--r-sm)` (+1px) |
| web/src/theme.css:47 | `.msg-body blockquote` #DDDDDD | `var(--line)` |
| web/src/theme.css:49 | `.tool-group` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:50 | `.tool-group-head` radius 4px | `var(--r-sm)` |
| web/src/theme.css:52 | `.tool-row` #fff | `var(--surface)` / --white |
| web/src/theme.css:52 | `.tool-row` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:52 | `.tool-row` radius 8px | `var(--r-md)` |
| web/src/theme.css:54 | `.tool-row pre` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:54 | `.tool-row pre` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:55 | `.composer` #8D8D8D | `var(--gray-600)` |
| web/src/theme.css:55 | `.composer` #fff | `var(--surface)` / --white |
| web/src/theme.css:55 | `.composer` radius 8px | `var(--r-md)` |
| web/src/theme.css:56 | `.composer:focus-within` shadow `0 0 0 1px var(--ink)` | `var(--ring)` |
| web/src/theme.css:60 | `.composer-input .tiptap p.is-editor-empt` #868686 | `var(--ink-faint)` |
| web/src/theme.css:62 | `.composer-input .tiptap blockquote` #DDDDDD | `var(--line)` |
| web/src/theme.css:63 | `.composer-input .tiptap pre` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:63 | `.composer-input .tiptap pre` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:65 | `.composer-input .tiptap :not(pre) > code` #F8F8F8 | `var(--surface-muted)` |
| web/src/theme.css:65 | `.composer-input .tiptap :not(pre) > code` #E0E0E0 | `var(--line)` |
| web/src/theme.css:65 | `.composer-input .tiptap :not(pre) > code` #E01E5A | `var(--danger)` |
| web/src/theme.css:65 | `.composer-input .tiptap :not(pre) > code` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:65 | `.composer-input .tiptap :not(pre) > code` radius 3px | `var(--r-sm)` (+1px) |
| web/src/theme.css:67 | `.composer-input .tiptap .mention` #E8F5FA | `var(--accent-soft)` |
| web/src/theme.css:67 | `.composer-input .tiptap .mention` radius 3px | `var(--r-sm)` (+1px) |
| web/src/theme.css:68 | `.composer-tools .icon-btn[aria-pressed="` #E8E8E8 | `var(--surface-pressed)` |
| web/src/theme.css:69 | `.link-box` #fff | `var(--surface)` / --white |
| web/src/theme.css:69 | `.link-box` radius 8px | `var(--r-md)` |
| web/src/theme.css:69 | `.link-box` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:70 | `.link-box input` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:70 | `.link-box input` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:71 | `.link-box input:focus` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/theme.css:72 | `.composer-thumb` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:74 | `.composer-thumb button` #fff | `var(--surface)` / --white |
| web/src/theme.css:74 | `.composer-thumb button` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:78 | `.msg-images img` #fff | `var(--surface)` / --white |
| web/src/theme.css:78 | `.msg-images img` radius 8px | `var(--r-md)` |
| web/src/theme.css:82 | `.emoji-picker` #fff | `var(--surface)` / --white |
| web/src/theme.css:82 | `.emoji-picker` radius 8px | `var(--r-md)` |
| web/src/theme.css:82 | `.emoji-picker` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:83 | `.emoji-picker button` font-size 20px | keep: glyph size (emoji, avatar letter, icon) |
| web/src/theme.css:83 | `.emoji-picker button` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:84 | `.emoji-picker button:hover, .emoji-picke` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:86 | `.mode-btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:86 | `.mode-btn` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:86 | `.mode-btn` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:87 | `.mode-btn:hover, .mode-btn[aria-expanded` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:89 | `.mode-pop` #fff | `var(--surface)` / --white |
| web/src/theme.css:89 | `.mode-pop` radius 8px | `var(--r-md)` |
| web/src/theme.css:89 | `.mode-pop` shadow `0 8px 24px rgba(0,0,0,.18)` | `var(--shadow-pop)` |
| web/src/theme.css:90 | `.mode-pop button` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:92 | `.mode-pop button:hover, .mode-pop button` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:93 | `.mode-text` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:94 | `.mode-text span` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:97 | `.composer-bar` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:98 | `.composer-plus` #F1EFF1 | `var(--surface-hover)` |
| web/src/theme.css:102 | `.send-btn` #007A5A | `var(--success)` |
| web/src/theme.css:102 | `.send-btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:102 | `.send-btn` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:102 | `.send-btn` radius 4px | `var(--r-sm)` |
| web/src/theme.css:103 | `.send-btn:disabled` #E8E8E8 | `var(--surface-pressed)` |
| web/src/theme.css:103 | `.send-btn:disabled` #A0A0A0 | `var(--ink-faint)` |
| web/src/theme.css:119 | `.avatar-stack > *` #fff | `var(--surface)` / --white |
| web/src/theme.css:119 | `.avatar-stack > *` radius 8px | `var(--r-md)` |
| web/src/theme.css:120 | `.avatar-stack .msg-avatar` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:122 | `.live-bubble` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:122 | `.live-bubble` radius 4px 14px 14px 14px | keep: shaped (bubble tail, bar end) |
| web/src/theme.css:148 | `.route-chip` #EEF3FF | `var(--accent-soft)` |
| web/src/theme.css:148 | `.route-chip` #C9D8FF | `var(--accent-line)` |
| web/src/theme.css:148 | `.route-chip` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:148 | `.route-chip` radius 999px | `var(--r-pill)` |
| web/src/theme.css:162 | `.emoji-field` font-size 17px | `var(--text-lead)` |
| web/src/theme.css:275 | `.ask-tag` #FFF4CC | `var(--warn-soft)` |
| web/src/theme.css:275 | `.ask-tag` #8A4B00 | `var(--warn-ink)` |
| web/src/theme.css:275 | `.ask-tag` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:275 | `.ask-tag` radius 999px | `var(--r-pill)` |
| web/src/theme.css:355 | `.ask-card` #F2D675 | `var(--warn-line)` |
| web/src/theme.css:355 | `.ask-card` #E8A800 | `var(--warn)` |
| web/src/theme.css:355 | `.ask-card` #FFFCF0 | `var(--warn-faint)` |
| web/src/theme.css:355 | `.ask-card` radius 8px | `var(--r-md)` |
| web/src/theme.css:356 | `.ask-card.answered` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:356 | `.ask-card.answered` #FAFAFB | `var(--surface-muted)` |
| web/src/theme.css:357 | `.ask-state` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:357 | `.ask-state` radius 999px | `var(--r-pill)` |
| web/src/theme.css:358 | `.ask-state.waiting` #FFF4CC | `var(--warn-soft)` |
| web/src/theme.css:358 | `.ask-state.waiting` #8A4B00 | `var(--warn-ink)` |
| web/src/theme.css:361 | `.ask-reply textarea` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:361 | `.ask-reply textarea` #fff | `var(--surface)` / --white |
| web/src/theme.css:361 | `.ask-reply textarea` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:361 | `.ask-reply textarea` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:362 | `.ask-reply textarea:focus` shadow `0 0 0 1px var(--ink)` | `var(--ring)` |
| web/src/theme.css:364 | `.qc` #fff | `var(--surface)` / --white |
| web/src/theme.css:364 | `.qc` radius 14px | `var(--r-lg)` (-2px) |
| web/src/theme.css:364 | `.qc` shadow `0 1px 2px rgba(0,0,0,.04)` | `var(--shadow-card)` |
| web/src/theme.css:365 | `.qc-top` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:368 | `.qc-kicker` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:369 | `.qc-title` font-size 17px | `var(--text-lead)` |
| web/src/theme.css:370 | `.qc-pager` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:371 | `.qc-icon-btn` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:374 | `.qc-row` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:374 | `.qc-row` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:375 | `.qc-row + .qc-row::before` #EDEDED | `var(--line-soft)` |
| web/src/theme.css:376 | `.qc-row:hover, .qc-row:focus-visible` #F4F4F4 | `var(--surface-hover)` |
| web/src/theme.css:378 | `.qc-row.on` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:380 | `.qc-key` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:380 | `.qc-key` #E4E4E4 | `var(--line)` |
| web/src/theme.css:380 | `.qc-key` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:380 | `.qc-key` radius 8px | `var(--r-md)` |
| web/src/theme.css:381 | `.qc-row.on .qc-key, .qc-key.dark` #fff | `var(--surface)` / --white |
| web/src/theme.css:384 | `.qc-desc` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:385 | `.qc-rec` #EFEFEF | `var(--line-soft)` |
| web/src/theme.css:385 | `.qc-rec` font-size 11px | `var(--text-2xs)` (12, +1) |
| web/src/theme.css:385 | `.qc-rec` radius 999px | `var(--r-pill)` |
| web/src/theme.css:387 | `.qc-other` #F6F6F6 | `var(--surface-hover)` |
| web/src/theme.css:387 | `.qc-other` radius 12px | `var(--r-lg)` |
| web/src/theme.css:388 | `.qc-other:focus-within` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:388 | `.qc-other:focus-within` shadow `0 0 0 1px #BBBABB inset` | `var(--shadow-card)` |
| web/src/theme.css:389 | `.qc-other input` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:391 | `.qc-hints` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:394 | `.qc-note` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:397 | `.qc-compact.done` #FAFAFB | `var(--surface-muted)` |
| web/src/theme.css:398 | `.qc-meta` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:399 | `.qc-state` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:399 | `.qc-state` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:399 | `.qc-state` radius 999px | `var(--r-pill)` |
| web/src/theme.css:400 | `.q-summary, .msg-body .q-summary` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:403 | `.q-pinned .qc` shadow `0 2px 10px rgba(0,0,0,.07)` | `var(--shadow-card)` |
| web/src/theme.css:405 | `.queue-strip` #F4F2F4 | `var(--surface-hover)` |
| web/src/theme.css:405 | `.queue-strip` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:405 | `.queue-strip` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:410 | `.queue-stop` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:410 | `.queue-stop` radius 4px | `var(--r-sm)` |
| web/src/theme.css:411 | `.queue-stop:hover, .queue-stop:focus-vis` #E01E5A | `var(--danger)` |
| web/src/theme.css:411 | `.queue-stop:hover, .queue-stop:focus-vis` #fff | `var(--surface)` / --white |
| web/src/theme.css:413 | `.cost-chip.near` #FFF4CC | `var(--warn-soft)` |
| web/src/theme.css:413 | `.cost-chip.near` #F2D675 | `var(--warn-line)` |
| web/src/theme.css:413 | `.cost-chip.near` #8A4B00 | `var(--warn-ink)` |
| web/src/theme.css:414 | `.cost-chip.over` #FDE8EE | `var(--danger-soft)` |
| web/src/theme.css:414 | `.cost-chip.over` #F4B6C7 | `var(--danger-line)` |
| web/src/theme.css:414 | `.cost-chip.over` #B0103F | `var(--danger-ink)` |
| web/src/theme.css:437 | `.msg-wrap > .more-btn` shadow `0 1px 3px rgba(0,0,0,.08)` | `var(--shadow-card)` |
| web/src/theme.css:465 | `.summary-label` #fff | `var(--surface)` / --white |
| web/src/theme.css:465 | `.summary-label` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:465 | `.summary-label` radius 999px | `var(--r-pill)` |
| web/src/theme.css:471 | `.file-card` #fff | `var(--surface)` / --white |
| web/src/theme.css:471 | `.file-card` radius 8px | `var(--r-md)` |
| web/src/theme.css:472 | `.file-card:hover` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:472 | `.file-card:hover` shadow `0 1px 3px rgba(0,0,0,.08)` | `var(--shadow-card)` |
| web/src/theme.css:474 | `.file-card-main` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:476 | `.file-card-icon` #EEF3FF | `var(--accent-soft)` |
| web/src/theme.css:476 | `.file-card-icon` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:477 | `.file-card.gone .file-card-icon` #F1EFF1 | `var(--surface-hover)` |
| web/src/theme.css:478 | `.file-card-name` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:479 | `.file-card-meta` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:480 | `.file-cards-more` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:483 | `.lightbox > img` #fff | `var(--surface)` / --white |
| web/src/theme.css:483 | `.lightbox > img` radius 4px | `var(--r-sm)` |
| web/src/theme.css:483 | `.lightbox > img` shadow `0 8px 32px rgba(0,0,0,.4)` | `var(--shadow-modal)` |
| web/src/theme.css:484 | `.lightbox-bar` #fff | `var(--surface)` / --white |
| web/src/theme.css:484 | `.lightbox-bar` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:485 | `.lightbox-btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:485 | `.lightbox-btn` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:487 | `.lightbox-nav` #fff | `var(--surface)` / --white |
| web/src/theme.css:487 | `.lightbox-nav` radius 8px | `var(--r-md)` |
| web/src/theme.css:490 | `.file-panel` #fff | `var(--surface)` / --white |
| web/src/theme.css:490 | `.file-panel` shadow `-8px 0 24px rgba(0,0,0,.15)` | `var(--shadow-modal)` |
| web/src/theme.css:493 | `.file-panel-note` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:494 | `.file-frame` #fff | `var(--surface)` / --white |
| web/src/theme.css:495 | `.file-md` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:496 | `.file-code` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:498 | `.file-table` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:500 | `.file-table th` #F8F8F8 | `var(--surface-muted)` |
| web/src/theme.css:502 | `.file-md h1` font-size 24px | keep: glyph size (emoji, avatar letter, icon) |
| web/src/theme.css:502 | `.file-md h2` font-size 19px | `var(--text-heading)` (18, -1) |
| web/src/theme.css:503 | `.file-md h3, .file-md h4` font-size 16px | `var(--text-base)` |
| web/src/index.css:185 | `.tip-card` #F5F9FD | `var(--info-soft)` |
| web/src/index.css:185 | `.tip-card` #D5E5F6 | `var(--accent-line)` |
| web/src/index.css:185 | `.tip-card` font-size 14px | `var(--text-ui)` |
| web/src/index.css:185 | `.tip-card` radius 8px | `var(--r-md)` |
| web/src/index.css:186 | `.tip-badge` #1B5C99 | `var(--accent-ink)` |
| web/src/index.css:186 | `.tip-badge` #fff | `var(--surface)` / --white |
| web/src/index.css:186 | `.tip-badge` font-size 11px | `var(--text-2xs)` (12, +1) |
| web/src/index.css:186 | `.tip-badge` radius 4px | `var(--r-sm)` |
| web/src/index.css:186 | `.tip-badge` weight 800 | 900 (what the browser draws today) |
| web/src/components/ApprovalCard.tsx:28 | `text-[15px]` | `text-sm` |
| web/src/components/ApprovalCard.tsx:31 | style `color: 'var(--ink-muted)', cursor: 'pointer'` | a class or Tailwind layout utility |
| web/src/components/ApprovalCard.tsx:31 | `text-[13px]` | `text-xs` |
| web/src/components/Composer.tsx:193 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/LiveIndicators.tsx:31 | style `zIndex: 10 - i` | keep: runtime value |
| web/src/components/LiveIndicators.tsx:39 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LiveIndicators.tsx:39 | `text-[13px]` | `text-xs` |
| web/src/components/MentionPopover.tsx:8 | style `border: '1px solid var(--line)', boxShadow: '0 8px` | keep: runtime value |
| web/src/components/MentionPopover.tsx:9 | style `color: 'var(--ink-muted)', borderBottom: '1px soli` | a class or Tailwind layout utility |
| web/src/components/MentionPopover.tsx:9 | `text-[12px]` | `text-2xs` |
| web/src/components/MentionPopover.tsx:14 | `text-[15px]` | `text-sm` |
| web/src/components/MentionPopover.tsx:15 | colour #fff | `var(--surface / --white)` |
| web/src/components/MentionPopover.tsx:18 | style `width: 20, height: 20` | a class or Tailwind layout utility |
| web/src/components/MentionPopover.tsx:20 | style `color: i === selected ? 'rgba(255,255,255,.8)' : '` | keep: runtime value |
| web/src/components/MentionPopover.tsx:20 | `text-[13px]` | `text-xs` |
| web/src/components/MessagePane.tsx:84 | style `height: 80, borderBottom: '1px solid var(--line)'` | a class or Tailwind layout utility |
| web/src/components/MessagePane.tsx:86 | `text-[19px]` | `text-heading (18, -1)` |
| web/src/components/MessagePane.tsx:88 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessagePane.tsx:100 | style `color: 'var(--ink-muted)', marginTop: 4` | a class or Tailwind layout utility |
| web/src/components/MessagePane.tsx:100 | `text-[14px]` | `text-ui` |
| web/src/components/MessagePane.tsx:102 | style `color: target?.warning ? '#E01E5A' : undefined` | keep: runtime value |
| web/src/components/MessagePane.tsx:114 | style `opacity: 0.75` | a class or Tailwind layout utility |
| web/src/components/MessagePane.tsx:120 | style `color: 'var(--ink-muted)', borderColor: 'var(--lin` | a class or Tailwind layout utility |
| web/src/components/MessagePane.tsx:120 | `text-[14px]` | `text-ui` |
| web/src/components/MessagePane.tsx:128 | style `width: 64, height: 64, fontSize: 40` | a class or Tailwind layout utility |
| web/src/components/MessagePane.tsx:129 | `text-[25px]` | `text-title` |
| web/src/components/MessagePane.tsx:130 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessagePane.tsx:157 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessagePane.tsx:157 | `text-[14px]` | `text-ui` |
| web/src/components/MessageRow.tsx:52 | `text-[15px]` | `text-sm` |
| web/src/components/MessageRow.tsx:55 | `text-[14px]` | `text-ui` |
| web/src/components/MessageRow.tsx:56 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessageRow.tsx:56 | `text-[13px]` | `text-xs` |
| web/src/components/MessageRow.tsx:58 | `text-[14px]` | `text-ui` |
| web/src/components/MessageRow.tsx:79 | style `marginBottom: 0` | a class or Tailwind layout utility |
| web/src/components/MessageRow.tsx:100 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessageRow.tsx:102 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MessageRow.tsx:102 | `text-[12px]` | `text-2xs` |
| web/src/components/MessageRow.tsx:104 | `text-[15px]` | `text-sm` |
| web/src/components/SummaryPanel.tsx:29 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/SummaryPanel.tsx:30 | `text-[14px]` | `text-ui` |
| web/src/components/SummaryPanel.tsx:31 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/SummaryPanel.tsx:34 | `text-[13px]` | `text-xs` |
| web/src/components/ToolCallRow.tsx:21 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ToolCallRow.tsx:45 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/Viewer.tsx:93 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Viewer.tsx:93 | `text-[12px]` | `text-2xs` |

## Welcome and home (37)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/index.css:147 | `.welcome-page` #fff | `var(--surface)` / --white |
| web/src/index.css:150 | `.welcome-title` font-size 29px | `var(--text-title)` (25, -4) |
| web/src/index.css:151 | `.welcome-lead` font-size 16px | `var(--text-base)` |
| web/src/index.css:154 | `.welcome-card` #fff | `var(--surface)` / --white |
| web/src/index.css:154 | `.welcome-card` radius 12px | `var(--r-lg)` |
| web/src/index.css:155 | `.assistant-card` #FBF8FC | `var(--assistant-grad)` |
| web/src/index.css:155 | `.assistant-card` #F3EDF6 | `var(--assistant-grad)` |
| web/src/index.css:156 | `.welcome-progress` #EEEDEE | `var(--line-soft)` / --surface-pressed |
| web/src/index.css:156 | `.welcome-progress` radius 999px | `var(--r-pill)` |
| web/src/index.css:157 | `.welcome-progress > span` #007A5A | `var(--success)` |
| web/src/index.css:159 | `.welcome-step` #F0EFF0 | `var(--line-soft)` |
| web/src/index.css:161 | `.welcome-step-mark` #BBBABB | `var(--line-strong)` |
| web/src/index.css:161 | `.welcome-step-mark` font-size 13px | `var(--text-xs)` |
| web/src/index.css:161 | `.welcome-step-mark` radius 999px | `var(--r-pill)` |
| web/src/index.css:162 | `.welcome-step.done .welcome-step-mark` #007A5A | `var(--success)` |
| web/src/index.css:162 | `.welcome-step.done .welcome-step-mark` #007A5A | `var(--success)` |
| web/src/index.css:162 | `.welcome-step.done .welcome-step-mark` #fff | `var(--surface)` / --white |
| web/src/index.css:163 | `.welcome-step-title` font-size 15px | `var(--text-sm)` |
| web/src/index.css:165 | `.welcome-step-text` font-size 14px | `var(--text-ui)` |
| web/src/index.css:167 | `.welcome-recent` radius 8px | `var(--r-md)` |
| web/src/index.css:169 | `.welcome-hash` radius 6px | `var(--r-md)` (+2px) |
| web/src/components/Welcome.tsx:41 | `text-[17px]` | `text-lead` |
| web/src/components/Welcome.tsx:42 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Welcome.tsx:42 | `text-[13px]` | `text-xs` |
| web/src/components/Welcome.tsx:43 | `text-[13px]` | `text-xs` |
| web/src/components/Welcome.tsx:45 | style `width: `${(done / steps.length) * 100}%`` | keep: runtime value |
| web/src/components/Welcome.tsx:79 | `text-[15px]` | `text-sm` |
| web/src/components/Welcome.tsx:80 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Welcome.tsx:80 | `text-[13px]` | `text-xs` |
| web/src/components/Welcome.tsx:98 | `text-[17px]` | `text-lead` |
| web/src/components/Welcome.tsx:99 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Welcome.tsx:99 | `text-[14px]` | `text-ui` |
| web/src/components/Welcome.tsx:108 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Welcome.tsx:108 | `text-[12px]` | `text-2xs` |
| web/src/components/Welcome.tsx:110 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/Welcome.tsx:110 | `text-[13px]` | `text-xs` |
| web/src/components/Welcome.tsx:116 | `text-[13px]` | `text-xs` |

## Agents page, agent page, agent form (156)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:149 | `.avatar-choice` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:157 | `.agent-section > h3` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:158 | `.agent-form .hint, .hint` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:159 | `.agent-form code` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:163 | `.seg` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:163 | `.seg` radius 4px | `var(--r-sm)` |
| web/src/theme.css:164 | `.seg button` #fff | `var(--surface)` / --white |
| web/src/theme.css:164 | `.seg button` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:165 | `.seg button + button` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:166 | `.seg button[aria-pressed="true"]` #fff | `var(--surface)` / --white |
| web/src/theme.css:168 | `.seg.small button` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:171 | `.agent-form .field.mono` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:199 | `.status-pill` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:199 | `.status-pill` radius 999px | `var(--r-pill)` |
| web/src/theme.css:210 | `.status-dot.s-backlog` #9E9E9E | `var(--ink-faint)` |
| web/src/theme.css:210 | `.status-dot.s-in_progress` #ECB22E | `var(--yellow)` (status and usage only) |
| web/src/theme.css:210 | `.status-dot.s-in_progress` #ECB22E55 | `var(--yellow)` (status and usage only) at 33% (color-mix) |
| web/src/theme.css:211 | `.status-dot.s-review` #1264A3 | `var(--accent)` |
| web/src/theme.css:211 | `.status-dot.s-review` #1264A355 | `var(--accent)` at 33% (color-mix) |
| web/src/theme.css:211 | `.status-dot.s-done` #2BAC76 | `var(--green)` |
| web/src/theme.css:211 | `.status-dot.s-done` #2BAC76 | `var(--green)` |
| web/src/theme.css:291 | `.stat-tile` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:292 | `.agent-card` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:296 | `.cost-bar` radius 0 4px 4px 0 | keep: shaped (bubble tail, bar end) |
| web/src/theme.css:298 | `.agent-activity` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:452 | `.usage-bar` #EDEDED | `var(--line-soft)` |
| web/src/theme.css:452 | `.usage-bar` radius 3px | `var(--r-sm)` (+1px) |
| web/src/theme.css:453 | `.usage-bar > span` radius 3px | `var(--r-sm)` (+1px) |
| web/src/index.css:40 | `.tpl-sub` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:41 | `.tpl-face` font-size 22px | `var(--text-heading)` (18, -4) |
| web/src/index.css:41 | `.tpl-face` radius 8px | `var(--r-md)` |
| web/src/index.css:42 | `.tpl-face.small` font-size 17px | `var(--text-lead)` |
| web/src/index.css:42 | `.tpl-face.small` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:43 | `.tpl-name` font-size 15px | `var(--text-sm)` |
| web/src/index.css:44 | `.tpl-cat` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:45 | `.tpl-desc` font-size 13px | `var(--text-xs)` |
| web/src/index.css:47 | `.tpl-model` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:47 | `.tpl-model` radius 4px | `var(--r-sm)` |
| web/src/index.css:48 | `.tpl-members` font-size 16px | `var(--text-base)` |
| web/src/index.css:51 | `.tpl-small` #fff | `var(--surface)` / --white |
| web/src/index.css:51 | `.tpl-small` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:52 | `.tpl-small:hover` shadow `0 2px 8px rgba(0,0,0,.06)` | `var(--shadow-card)` |
| web/src/index.css:106 | `.tpl-big` #fff | `var(--surface)` / --white |
| web/src/index.css:106 | `.tpl-big` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:107 | `.tpl-big:hover` shadow `0 2px 8px rgba(0,0,0,.06)` | `var(--shadow-card)` |
| web/src/index.css:110 | `.tpl-chip` #fff | `var(--surface)` / --white |
| web/src/index.css:110 | `.tpl-chip` font-size 14px | `var(--text-ui)` |
| web/src/index.css:110 | `.tpl-chip` radius 999px | `var(--r-pill)` |
| web/src/index.css:112 | `.tpl-chip[aria-pressed="true"]` #fff | `var(--surface)` / --white |
| web/src/index.css:118 | `.agents-title` font-size 25px | `var(--text-title)` |
| web/src/index.css:119 | `.agents-count` font-size 16px | `var(--text-base)` |
| web/src/index.css:121 | `.agents-sec-head h2` font-size 18px | `var(--text-heading)` |
| web/src/index.css:126 | `.agent-card` #fff | `var(--surface)` / --white |
| web/src/index.css:126 | `.agent-card` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:127 | `.agent-card:hover` shadow `0 2px 8px rgba(0,0,0,.06)` | `var(--shadow-card)` |
| web/src/index.css:131 | `.agent-card-plus` radius 8px | `var(--r-md)` |
| web/src/index.css:132 | `.agent-card-name` font-size 15px | `var(--text-sm)` |
| web/src/index.css:134 | `.agent-card-desc` font-size 13px | `var(--text-xs)` |
| web/src/index.css:135 | `.agent-live` #fff | `var(--surface)` / --white |
| web/src/index.css:139 | `.pack-list` radius 8px | `var(--r-md)` |
| web/src/index.css:140 | `.pack-list li` font-size 14px | `var(--text-ui)` |
| web/src/index.css:142 | `.pack-list .pack-desc` font-size 13px | `var(--text-xs)` |
| web/src/index.css:143 | `.pack-tag` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:143 | `.pack-tag` radius 4px | `var(--r-sm)` |
| web/src/index.css:144 | `.pack-tag.new` #E8F5EE | `var(--success-soft)` |
| web/src/index.css:144 | `.pack-tag.new` #1D7A52 | `var(--success-ink)` |
| web/src/index.css:194 | `.agents-hint` #F5F9FD | `var(--info-soft)` |
| web/src/index.css:194 | `.agents-hint` #D5E5F6 | `var(--accent-line)` |
| web/src/index.css:194 | `.agents-hint` font-size 14px | `var(--text-ui)` |
| web/src/index.css:194 | `.agents-hint` radius 8px | `var(--r-md)` |
| web/src/components/AgentForm.tsx:158 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:169 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:173 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:204 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:209 | colour #E01E5A | `var(--danger)` |
| web/src/components/AgentForm.tsx:215 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:222 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:231 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:240 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:257 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:261 | colour #E01E5A | `var(--danger)` |
| web/src/components/AgentForm.tsx:265 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:273 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:276 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:284 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:289 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:297 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:300 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:311 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/AgentForm.tsx:311 | `text-[14px]` | `text-ui` |
| web/src/components/AgentForm.tsx:313 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentForm.tsx:313 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:17 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:17 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:18 | `text-[27px]` | `text-title (25, -2)` |
| web/src/components/AgentPage.tsx:19 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:19 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:28 | `text-[16px]` | `text-base` |
| web/src/components/AgentPage.tsx:29 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:29 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:66 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:81 | style `height: 49, borderBottom: '1px solid var(--line)'` | a class or Tailwind layout utility |
| web/src/components/AgentPage.tsx:83 | `text-[19px]` | `text-heading (18, -1)` |
| web/src/components/AgentPage.tsx:95 | `text-[25px]` | `text-title` |
| web/src/components/AgentPage.tsx:96 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:96 | `text-[15px]` | `text-sm` |
| web/src/components/AgentPage.tsx:101 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/AgentPage.tsx:120 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:123 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:123 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:132 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:132 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:135 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/AgentPage.tsx:135 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:136 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:136 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:176 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/AgentPage.tsx:176 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:177 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:180 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:187 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:187 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:192 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:193 | style `width: `${maxConv ? Math.max(2, (measure(c) / maxC` | keep: runtime value |
| web/src/components/AgentPage.tsx:194 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:195 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:195 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:205 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:205 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:211 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:211 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:212 | style `color: 'var(--ink)'` | class `text-ink` |
| web/src/components/AgentPage.tsx:215 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:215 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:225 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:225 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:230 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:230 | `text-[13px]` | `text-xs` |
| web/src/components/AgentPage.tsx:235 | `text-[14px]` | `text-ui` |
| web/src/components/AgentPage.tsx:238 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentPage.tsx:238 | `text-[13px]` | `text-xs` |
| web/src/components/AgentsPage.tsx:40 | style `gridColumn: '2 / -1'` | a class or Tailwind layout utility |
| web/src/components/AgentsPage.tsx:89 | `text-[14px]` | `text-ui` |
| web/src/components/AgentsPage.tsx:94 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentsPage.tsx:94 | `text-[14px]` | `text-ui` |
| web/src/components/AgentsPage.tsx:159 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/AgentsPage.tsx:159 | `text-[14px]` | `text-ui` |
| web/src/components/AgentsPage.tsx:160 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentsPage.tsx:160 | `text-[14px]` | `text-ui` |
| web/src/components/AgentsPage.tsx:161 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AgentsPage.tsx:161 | `text-[14px]` | `text-ui` |
| web/src/components/UsagePanel.tsx:21 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/UsagePanel.tsx:22 | `text-[14px]` | `text-ui` |
| web/src/components/UsagePanel.tsx:23 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/UsagePanel.tsx:34 | style `width: `${pct}%`, background: pct >= 80 ? '#ECB22E` | keep: runtime value |
| web/src/components/UsagePanel.tsx:36 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |

## Task board, list and detail (117)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:176 | `.task-sub` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:178 | `.task-tab` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:178 | `.task-tab` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:178 | `.task-tab` weight 600 | 700 (what the browser draws today) |
| web/src/theme.css:179 | `.task-tab:hover` #F1F0F1 | `var(--surface-hover)` |
| web/src/theme.css:180 | `.task-tab[aria-selected="true"]` #EDEBED | `var(--line-soft)` / --surface-pressed |
| web/src/theme.css:184 | `.task-board` #fff | `var(--surface)` / --white |
| web/src/theme.css:192 | `.task-col` radius 10px | `var(--r-md)` (-2px) |
| web/src/theme.css:193 | `.task-col.s-backlog` #F9F9F9 | `var(--surface-muted)` |
| web/src/theme.css:193 | `.task-col.s-backlog` #EEEDEE | `var(--line-soft)` / --surface-pressed |
| web/src/theme.css:193 | `.task-col.s-backlog` #5F5E5B | `var(--ink-muted)` |
| web/src/theme.css:194 | `.task-col.s-in_progress` #FDFAF1 | `var(--warn-faint)` |
| web/src/theme.css:194 | `.task-col.s-in_progress` #FBF0CC | `var(--warn-soft)` |
| web/src/theme.css:194 | `.task-col.s-in_progress` #7A5A00 | `var(--warn-ink)` |
| web/src/theme.css:195 | `.task-col.s-review` #F5F9FD | `var(--info-soft)` |
| web/src/theme.css:195 | `.task-col.s-review` #E1EDFA | `var(--accent-soft)` |
| web/src/theme.css:195 | `.task-col.s-review` #1B5C99 | `var(--accent-ink)` |
| web/src/theme.css:196 | `.task-col.s-done` #F4FAF6 | `var(--success-faint)` |
| web/src/theme.css:196 | `.task-col.s-done` #DAF0E3 | `var(--success-soft)` |
| web/src/theme.css:196 | `.task-col.s-done` #1E7A4E | `var(--success-ink)` |
| web/src/theme.css:197 | `.task-col.drop-over` #C9D8FF | `var(--accent-line)` |
| web/src/theme.css:197 | `.task-col.drop-over` #EEF3FF | `var(--accent-soft)` |
| web/src/theme.css:201 | `.task-card` #fff | `var(--surface)` / --white |
| web/src/theme.css:201 | `.task-card` radius 8px | `var(--r-md)` |
| web/src/theme.css:201 | `.task-card` shadow `0 1px 1px rgba(0,0,0,.04)` | `var(--shadow-card)` |
| web/src/theme.css:202 | `.task-card:hover` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:202 | `.task-card:hover` shadow `0 2px 6px rgba(0,0,0,.08)` | `var(--shadow-card)` |
| web/src/theme.css:203 | `.task-card.active` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/theme.css:206 | `.task-card-title` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:207 | `.drop-line` radius 2px | `var(--r-sm)` (+2px) |
| web/src/theme.css:208 | `.task-empty` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:212 | `.prio-badge` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:212 | `.prio-badge` radius 999px | `var(--r-pill)` |
| web/src/theme.css:213 | `.branch-chip` #F1EFF1 | `var(--surface-hover)` |
| web/src/theme.css:213 | `.branch-chip` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:213 | `.branch-chip` radius 4px | `var(--r-sm)` |
| web/src/theme.css:214 | `.task-face` #F2EFF2 | `var(--surface-hover)` |
| web/src/theme.css:214 | `.task-face` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:215 | `.task-face-empty` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:216 | `.task-list` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:219 | `.task-list-head` #fff | `var(--surface)` / --white |
| web/src/theme.css:219 | `.task-list-head` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:220 | `.task-group-row` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:221 | `.task-row` #EFEFEF | `var(--line-soft)` |
| web/src/theme.css:221 | `.task-row.active` #EEF3FF | `var(--accent-soft)` |
| web/src/theme.css:222 | `.task-detail` #fff | `var(--surface)` / --white |
| web/src/theme.css:223 | `.task-title-input` font-size 21px | `var(--text-heading)` (18, -3) |
| web/src/theme.css:223 | `.task-title-input` radius 4px | `var(--r-sm)` |
| web/src/theme.css:224 | `.task-title-input:focus` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/theme.css:226 | `.task-fields > label` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:227 | `.task-desc` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:227 | `.task-desc` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:229 | `.task-desc-empty` #CFCFCF | `var(--line-dashed)` |
| web/src/theme.css:229 | `.task-desc-empty` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:229 | `.task-desc-empty` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:230 | `.task-desc-empty:hover` #9E9E9E | `var(--ink-faint)` |
| web/src/theme.css:326 | `.task-stack .task-face` #fff | `var(--surface)` / --white |
| web/src/theme.css:326 | `.task-stack .task-face` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:326 | `.task-stack .task-face` shadow `0 0 0 2px #fff` | `var(--shadow-card)` |
| web/src/theme.css:327 | `.task-working` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:330 | `.task-start-error` #A3123F | `var(--danger-ink)` |
| web/src/theme.css:330 | `.task-start-error` #FDEEF3 | `var(--danger-soft)` |
| web/src/theme.css:330 | `.task-start-error` #F5C3D2 | `var(--danger-line)` |
| web/src/theme.css:330 | `.task-start-error` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:330 | `.task-start-error` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:332 | `.task-err-dot` #E01E5A | `var(--danger)` |
| web/src/theme.css:333 | `.task-brief` #FAFAFB | `var(--surface-muted)` |
| web/src/theme.css:333 | `.task-brief` radius 8px | `var(--r-md)` |
| web/src/theme.css:334 | `.task-report` #F4F9F6 | `var(--success-faint)` |
| web/src/theme.css:334 | `.task-report` #CFE8DA | `var(--success-line)` |
| web/src/theme.css:334 | `.task-report` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:334 | `.task-report` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:346 | `.task-chip` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:347 | `.task-chip:hover` #BBBABB | `var(--line-strong)` |
| web/src/index.css:180 | `.empty-hint` #CFCDD0 | `var(--line-dashed)` |
| web/src/index.css:180 | `.empty-hint` #FBFAFB | `var(--surface-muted)` |
| web/src/index.css:180 | `.empty-hint` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:181 | `.empty-hint-title` font-size 15px | `var(--text-sm)` |
| web/src/index.css:182 | `.empty-hint-text` font-size 14px | `var(--text-ui)` |
| web/src/components/TaskBits.tsx:8 | colour #fff | `var(--surface / --white)` |
| web/src/components/TaskBits.tsx:8 | colour #E01E5A | `var(--danger)` |
| web/src/components/TaskBits.tsx:9 | colour #8A4B00 | `var(--warn-ink)` |
| web/src/components/TaskBits.tsx:9 | colour #FCE7C8 | `var(--warn-soft)` |
| web/src/components/TaskBits.tsx:10 | colour #1264A3 | `var(--accent)` |
| web/src/components/TaskBits.tsx:10 | colour #E1EEFA | `var(--accent-soft)` |
| web/src/components/TaskBits.tsx:11 | colour #616061 | `var(--ink-muted)` |
| web/src/components/TaskBits.tsx:11 | colour #EFEFEF | `var(--line-soft)` |
| web/src/components/TaskBits.tsx:17 | style `color: c.fg, background: c.bg` | keep: runtime value |
| web/src/components/TaskBits.tsx:31 | style `width: size, height: size` | keep: runtime value |
| web/src/components/TaskBoard.tsx:44 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskBoard.tsx:44 | `text-[14px]` | `text-ui` |
| web/src/components/TaskBoard.tsx:89 | `text-[13px]` | `text-xs` |
| web/src/components/TaskBoard.tsx:92 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskDetail.tsx:93 | style `borderBottom: '1px solid var(--line)'` | classes `border-b border-line` |
| web/src/components/TaskDetail.tsx:94 | `text-[17px]` | `text-lead` |
| web/src/components/TaskDetail.tsx:120 | `text-[14px]` | `text-ui` |
| web/src/components/TaskDetail.tsx:123 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskDetail.tsx:123 | `text-[13px]` | `text-xs` |
| web/src/components/TaskDetail.tsx:130 | `text-[14px]` | `text-ui` |
| web/src/components/TaskDetail.tsx:134 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskDetail.tsx:138 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskDetail.tsx:157 | `text-[14px]` | `text-ui` |
| web/src/components/TaskDetail.tsx:162 | `text-[14px]` | `text-ui` |
| web/src/components/TaskDetail.tsx:178 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/TaskDetail.tsx:178 | `text-[14px]` | `text-ui` |
| web/src/components/TaskDetail.tsx:186 | style `color: 'var(--ink-muted)', borderTop: '1px solid v` | a class or Tailwind layout utility |
| web/src/components/TaskDetail.tsx:186 | `text-[13px]` | `text-xs` |
| web/src/components/TaskList.tsx:24 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskList.tsx:34 | `text-[13px]` | `text-xs` |
| web/src/components/TaskList.tsx:43 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskList.tsx:44 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TaskPage.tsx:23 | style `gridColumn: '2 / -1', color: 'var(--ink-muted)'` | a class or Tailwind layout utility |
| web/src/components/TaskPage.tsx:25 | style `color: 'var(--ink)'` | class `text-ink` |
| web/src/components/TaskPage.tsx:25 | `text-[25px]` | `text-title` |
| web/src/components/TaskPage.tsx:34 | style `gridColumn: '2 / -1'` | a class or Tailwind layout utility |
| web/src/components/TaskPage.tsx:52 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/TaskPage.tsx:52 | `text-[14px]` | `text-ui` |

## Activity (46)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:238 | `.act-page` #fff | `var(--surface)` / --white |
| web/src/theme.css:239 | `.act-page > main` #fff | `var(--surface)` / --white |
| web/src/theme.css:242 | `.act-list-pane` #FCFBFD | `var(--purple-50)` |
| web/src/theme.css:242 | `.act-list-pane` #EAE7FA | `var(--purple-200)` |
| web/src/theme.css:245 | `.act-tab` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:248 | `.act-tab-count` #E01E5A | `var(--danger)` |
| web/src/theme.css:248 | `.act-tab-count` #fff | `var(--surface)` / --white |
| web/src/theme.css:248 | `.act-tab-count` font-size 11px | `var(--text-2xs)` (12, +1) |
| web/src/theme.css:248 | `.act-tab-count` radius 9px | `var(--r-md)` (-1px) |
| web/src/theme.css:250 | `.act-unreads` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:254 | `.act-day::before, .act-day::after` #CFC6D2 | `var(--purple-300)` |
| web/src/theme.css:255 | `.act-day span` #CFC6D2 | `var(--purple-300)` |
| web/src/theme.css:255 | `.act-day span` #fff | `var(--surface)` / --white |
| web/src/theme.css:255 | `.act-day span` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:255 | `.act-day span` radius 999px | `var(--r-pill)` |
| web/src/theme.css:256 | `.act-card` radius 8px | `var(--r-md)` |
| web/src/theme.css:258 | `.act-card.selected` #7A3E85 | `var(--brand)` |
| web/src/theme.css:258 | `.act-card.selected` #7A3E85 | `var(--brand)` |
| web/src/theme.css:258 | `.act-card.selected` #fff | `var(--surface)` / --white |
| web/src/theme.css:258 | `.act-card.selected` shadow `inset 0 0 0 1px #7A3E85` | `var(--shadow-card)` |
| web/src/theme.css:260 | `.act-name` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:262 | `.act-when` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:263 | `.act-place` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:264 | `.act-text` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:266 | `.act-dot` #E01E5A | `var(--danger)` |
| web/src/theme.css:268 | `.act-card .more-btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:268 | `.act-card .more-btn` radius 4px | `var(--r-sm)` |
| web/src/index.css:192 | `.act-empty-list li` #E6E3F0 | `var(--purple-200)` |
| web/src/index.css:192 | `.act-empty-list li` font-size 14px | `var(--text-ui)` |
| web/src/index.css:192 | `.act-empty-list li` radius 8px | `var(--r-md)` |
| web/src/index.css:193 | `.act-empty-list .act-empty-icon` #EEEBF7 | `var(--purple-100)` |
| web/src/index.css:193 | `.act-empty-list .act-empty-icon` font-size 15px | `var(--text-sm)` |
| web/src/index.css:193 | `.act-empty-list .act-empty-icon` radius 6px | `var(--r-md)` (+2px) |
| web/src/components/ActivityPage.tsx:48 | style `gridColumn: '2 / -1'` | a class or Tailwind layout utility |
| web/src/components/ActivityPage.tsx:51 | `text-[19px]` | `text-heading (18, -1)` |
| web/src/components/ActivityPage.tsx:68 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ActivityPage.tsx:68 | `text-[13px]` | `text-xs` |
| web/src/components/ActivityPage.tsx:72 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ActivityPage.tsx:72 | `text-[15px]` | `text-sm` |
| web/src/components/ActivityPage.tsx:101 | `text-[17px]` | `text-lead` |
| web/src/components/ActivityPage.tsx:102 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ActivityPage.tsx:102 | `text-[14px]` | `text-ui` |
| web/src/components/ActivityPage.tsx:122 | style `width: 36, height: 36, background: '#F2EFF2'` | a class or Tailwind layout utility |
| web/src/components/ActivityPage.tsx:144 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ActivityPage.tsx:149 | style `color: 'var(--ink)'` | class `text-ink` |
| web/src/components/ActivityPage.tsx:149 | `text-[17px]` | `text-lead` |

## Modals (286)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:19 | `.folder-list` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:19 | `.folder-list` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:335 | `.chg-file` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:336 | `.chg-file > button` #FAFAFB | `var(--surface-muted)` |
| web/src/theme.css:336 | `.chg-file > button` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:338 | `.chg-diff` #fff | `var(--surface)` / --white |
| web/src/theme.css:338 | `.chg-diff` font-size 12px | `var(--text-2xs)` |
| web/src/theme.css:340 | `.chg-diff .add` #E6F6EC | `var(--success-soft)` |
| web/src/theme.css:340 | `.chg-diff .add` #135E33 | `var(--success-ink)` |
| web/src/theme.css:341 | `.chg-diff .del` #FDECEF | `var(--danger-soft)` |
| web/src/theme.css:341 | `.chg-diff .del` #9B1C3A | `var(--danger-ink)` |
| web/src/theme.css:342 | `.chg-diff .hunk` #F3F4F8 | `var(--surface-hover)` |
| web/src/theme.css:343 | `.chg-add` #1B7F46 | `var(--success-ink)` |
| web/src/theme.css:344 | `.chg-del` #C0254A | `var(--danger-ink)` |
| web/src/theme.css:345 | `.chg-note` #FFF6DD | `var(--warn-faint)` |
| web/src/theme.css:345 | `.chg-note` #F2DB99 | `var(--warn-line)` |
| web/src/theme.css:345 | `.chg-note` #6B4D00 | `var(--warn-ink)` |
| web/src/theme.css:345 | `.chg-note` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:345 | `.chg-note` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:13 | `.modal-box` #fff | `var(--surface)` / --white |
| web/src/index.css:13 | `.modal-box` radius 12px | `var(--r-lg)` |
| web/src/index.css:13 | `.modal-box` shadow `0 25px 50px -12px rgba(0,0,0,.25)` | `var(--shadow-modal)` |
| web/src/index.css:20 | `.form-actions` #fff | `var(--surface)` / --white |
| web/src/index.css:21 | `.new-agent-tabs` #F8F7F8 | `var(--surface-muted)` |
| web/src/index.css:22 | `.new-agent-tabs-title` font-size 13px | `var(--text-xs)` |
| web/src/index.css:23 | `.new-agent-tab` font-size 15px | `var(--text-sm)` |
| web/src/index.css:23 | `.new-agent-tab` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:24 | `.new-agent-tab:hover` #EDEBED | `var(--line-soft)` / --surface-pressed |
| web/src/index.css:25 | `.new-agent-tab[aria-current="page"]` #fff | `var(--surface)` / --white |
| web/src/index.css:55 | `.import-source` #fff | `var(--surface)` / --white |
| web/src/index.css:55 | `.import-source` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:57 | `.import-source[aria-checked="true"]` #F2F7FC | `var(--accent-soft)` |
| web/src/index.css:57 | `.import-source[aria-checked="true"]` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/index.css:59 | `.import-source-name` font-size 15px | `var(--text-sm)` |
| web/src/index.css:60 | `.import-source-hint` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:63 | `.imp-count` font-size 13px | `var(--text-xs)` |
| web/src/index.css:67 | `.imp-card` #fff | `var(--surface)` / --white |
| web/src/index.css:67 | `.imp-card` radius 12px | `var(--r-lg)` |
| web/src/index.css:69 | `.imp-card:hover` shadow `0 2px 8px rgba(0,0,0,.06)` | `var(--shadow-card)` |
| web/src/index.css:70 | `.imp-card[data-picked="true"]` #F2F7FC | `var(--accent-soft)` |
| web/src/index.css:70 | `.imp-card[data-picked="true"]` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/index.css:72 | `.imp-card[data-added="true"]` #FAFAFA | `var(--surface-muted)` |
| web/src/index.css:75 | `.imp-avatar` #fff | `var(--surface)` / --white |
| web/src/index.css:75 | `.imp-avatar` font-size 18px | `var(--text-heading)` |
| web/src/index.css:75 | `.imp-avatar` radius 10px | `var(--r-md)` (-2px) |
| web/src/index.css:77 | `.imp-name` font-size 15px | `var(--text-sm)` |
| web/src/index.css:78 | `.imp-desc` font-size 13px | `var(--text-xs)` |
| web/src/index.css:79 | `.imp-facts` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:83 | `.imp-chip` #F1F1F1 | `var(--surface-hover)` |
| web/src/index.css:83 | `.imp-chip` #555 | `var(--ink-muted)` |
| web/src/index.css:83 | `.imp-chip` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:83 | `.imp-chip` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:84 | `.imp-id` #fff | `var(--surface)` / --white |
| web/src/index.css:84 | `.imp-id` radius 6px | `var(--r-md)` (+2px) |
| web/src/index.css:90 | `.imp-cog[data-level="out"]` #B42340 | `var(--danger-ink)` |
| web/src/index.css:92 | `.imp-cog-num` font-size 16px | `var(--text-base)` |
| web/src/index.css:92 | `.imp-cog-num` weight 800 | 900 (what the browser draws today) |
| web/src/index.css:93 | `.imp-cog-label` font-size 11px | `var(--text-2xs)` (12, +1) |
| web/src/index.css:94 | `.imp-cog[data-level="out"] .imp-cog-labe` #B42340 | `var(--danger-ink)` |
| web/src/index.css:95 | `.imp-skel` #E6E6E6 | `var(--surface-pressed)` |
| web/src/index.css:95 | `.imp-skel` #F2F2F2 | `var(--surface-hover)` |
| web/src/index.css:95 | `.imp-skel` #E6E6E6 | `var(--surface-pressed)` |
| web/src/index.css:95 | `.imp-skel` radius 4px | `var(--r-sm)` |
| web/src/index.css:97 | `.imp-pill` font-size 12px | `var(--text-2xs)` |
| web/src/index.css:97 | `.imp-pill` radius 999px | `var(--r-pill)` |
| web/src/index.css:98 | `.imp-pill-added` #E8F5EE | `var(--success-soft)` |
| web/src/index.css:98 | `.imp-pill-added` #1D7A4E | `var(--success-ink)` |
| web/src/index.css:99 | `.imp-check` #C8C8C8 | `var(--line-dashed)` |
| web/src/index.css:99 | `.imp-check` #fff | `var(--surface)` / --white |
| web/src/index.css:99 | `.imp-check` #fff | `var(--surface)` / --white |
| web/src/index.css:99 | `.imp-check` radius 999px | `var(--r-pill)` |
| web/src/index.css:103 | `.imp-card[data-off="true"] .imp-check` #DDD | `var(--line)` |
| web/src/components/AddWorkspaceModal.tsx:34 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/AddWorkspaceModal.tsx:35 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/AddWorkspaceModal.tsx:35 | `text-[14px]` | `text-ui` |
| web/src/components/AddWorkspaceModal.tsx:38 | `text-[14px]` | `text-ui` |
| web/src/components/AddWorkspaceModal.tsx:41 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/ChangesPanel.tsx:49 | `text-[21px]` | `text-heading (18, -3)` |
| web/src/components/ChangesPanel.tsx:52 | `text-[15px]` | `text-sm` |
| web/src/components/ChangesPanel.tsx:53 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/ChangesPanel.tsx:53 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:113 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:113 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:118 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:118 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:129 | `text-[15px]` | `text-sm` |
| web/src/components/ChangesPanel.tsx:132 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:132 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:145 | `text-[12px]` | `text-2xs` |
| web/src/components/ChangesPanel.tsx:158 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:159 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:162 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:162 | `text-[12px]` | `text-2xs` |
| web/src/components/ChangesPanel.tsx:164 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:164 | `text-[13px]` | `text-xs` |
| web/src/components/ChangesPanel.tsx:173 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:183 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:185 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:185 | `text-[13px]` | `text-xs` |
| web/src/components/ChangesPanel.tsx:190 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:190 | `text-[13px]` | `text-xs` |
| web/src/components/ChangesPanel.tsx:193 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:193 | `text-[14px]` | `text-ui` |
| web/src/components/ChangesPanel.tsx:198 | `text-[13px]` | `text-xs` |
| web/src/components/ChangesPanel.tsx:199 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ChangesPanel.tsx:199 | `text-[14px]` | `text-ui` |
| web/src/components/DetailsModal.tsx:71 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/DetailsModal.tsx:77 | style `borderBottom: '1px solid var(--line)'` | classes `border-b border-line` |
| web/src/components/DetailsModal.tsx:90 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/DetailsModal.tsx:90 | `text-[14px]` | `text-ui` |
| web/src/components/DetailsModal.tsx:105 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/DetailsModal.tsx:110 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/DetailsModal.tsx:121 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/DetailsModal.tsx:122 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/DetailsModal.tsx:122 | `text-[14px]` | `text-ui` |
| web/src/components/FolderField.tsx:28 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/FolderField.tsx:29 | `text-[14px]` | `text-ui` |
| web/src/components/FolderField.tsx:31 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/FolderField.tsx:31 | `text-[14px]` | `text-ui` |
| web/src/components/FolderField.tsx:35 | `text-[14px]` | `text-ui` |
| web/src/components/FolderField.tsx:38 | style `color: '#E8912D'` | a class or Tailwind layout utility |
| web/src/components/FolderField.tsx:41 | `text-[14px]` | `text-ui` |
| web/src/components/FolderField.tsx:47 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/FolderField.tsx:51 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/FolderPicker.tsx:28 | `text-[14px]` | `text-ui` |
| web/src/components/FolderPicker.tsx:31 | `text-[14px]` | `text-ui` |
| web/src/components/FolderPicker.tsx:32 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/FolderPicker.tsx:40 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/FolderPicker.tsx:41 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:81 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/LimitsForm.tsx:82 | `text-[14px]` | `text-ui` |
| web/src/components/LimitsForm.tsx:84 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:86 | `text-[14px]` | `text-ui` |
| web/src/components/LimitsForm.tsx:87 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/LimitsForm.tsx:87 | `text-[12px]` | `text-2xs` |
| web/src/components/LimitsForm.tsx:91 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/LimitsForm.tsx:94 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:101 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:108 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:112 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:115 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:117 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/LimitsForm.tsx:118 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/LimitsForm.tsx:121 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MembersEditor.tsx:39 | `text-[14px]` | `text-ui` |
| web/src/components/MembersEditor.tsx:48 | `text-[15px]` | `text-sm` |
| web/src/components/MembersEditor.tsx:50 | style `background: 'var(--hover-row)', color: 'var(--ink-` | class `bg-surface-muted` (+ text colour class) |
| web/src/components/MembersEditor.tsx:50 | `text-[12px]` | `text-2xs` |
| web/src/components/MembersEditor.tsx:51 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MembersEditor.tsx:51 | `text-[12px]` | `text-2xs` |
| web/src/components/MembersEditor.tsx:53 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MembersEditor.tsx:53 | `text-[13px]` | `text-xs` |
| web/src/components/MembersEditor.tsx:63 | style `border: '1px solid var(--line)', background: '#FAF` | a class or Tailwind layout utility |
| web/src/components/MembersEditor.tsx:63 | `text-[14px]` | `text-ui` |
| web/src/components/MembersEditor.tsx:77 | style `marginTop: 0` | a class or Tailwind layout utility |
| web/src/components/MembersEditor.tsx:84 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/MembersEditor.tsx:84 | `text-[13px]` | `text-xs` |
| web/src/components/MembersModal.tsx:18 | style `borderBottom: '1px solid var(--line)'` | classes `border-b border-line` |
| web/src/components/MembersModal.tsx:19 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/MembersModal.tsx:27 | `text-[15px]` | `text-sm` |
| web/src/components/MembersModal.tsx:31 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MembersModal.tsx:31 | `text-[14px]` | `text-ui` |
| web/src/components/MemoryEditor.tsx:109 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MemoryEditor.tsx:117 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MemoryEditor.tsx:118 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/MemoryEditor.tsx:137 | style `color: 'var(--accent)'` | class `text-accent` |
| web/src/components/MemoryEditor.tsx:146 | style `color: error ? '#E01E5A' : 'var(--ink-muted)'` | keep: runtime value |
| web/src/components/NewAgentModal.tsx:70 | `text-[22px]` | `text-heading (18, -4)` |
| web/src/components/NewAgentModal.tsx:72 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:72 | `text-[13px]` | `text-xs` |
| web/src/components/NewAgentModal.tsx:111 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/NewAgentModal.tsx:111 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:112 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:112 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:113 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:113 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:129 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:219 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:219 | `text-[13px]` | `text-xs` |
| web/src/components/NewAgentModal.tsx:222 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/NewAgentModal.tsx:222 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:223 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:223 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:224 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:224 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:235 | `text-[13px]` | `text-xs` |
| web/src/components/NewAgentModal.tsx:236 | `text-[13px]` | `text-xs` |
| web/src/components/NewAgentModal.tsx:240 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewAgentModal.tsx:240 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:248 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/NewAgentModal.tsx:249 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/NewAgentModal.tsx:249 | `text-[14px]` | `text-ui` |
| web/src/components/NewAgentModal.tsx:278 | style `background: placeholderColor(c.key)` | keep: runtime value |
| web/src/components/NewChannelModal.tsx:43 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/NewChannelModal.tsx:45 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:45 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:46 | style `color: 'var(--ink)'` | class `text-ink` |
| web/src/components/NewChannelModal.tsx:46 | `text-[13px]` | `text-xs` |
| web/src/components/NewChannelModal.tsx:49 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:50 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:54 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:61 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:61 | `text-[13px]` | `text-xs` |
| web/src/components/NewChannelModal.tsx:65 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:65 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:69 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:70 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:71 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:71 | `text-[13px]` | `text-xs` |
| web/src/components/NewChannelModal.tsx:76 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:82 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:82 | `text-[13px]` | `text-xs` |
| web/src/components/NewChannelModal.tsx:87 | `text-[14px]` | `text-ui` |
| web/src/components/NewChannelModal.tsx:89 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/NewChannelModal.tsx:89 | `text-[13px]` | `text-xs` |
| web/src/components/NewChannelModal.tsx:91 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/ProfileModal.tsx:60 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/ProfileModal.tsx:67 | `text-[16px]` | `text-base` |
| web/src/components/ProfileModal.tsx:70 | style `color: nameError ? '#E01E5A' : 'var(--ink-muted)'` | keep: runtime value |
| web/src/components/ProfileModal.tsx:70 | `text-[14px]` | `text-ui` |
| web/src/components/ProfileModal.tsx:76 | `text-[16px]` | `text-base` |
| web/src/components/ProfileModal.tsx:91 | style `width: big` | keep: runtime value |
| web/src/components/ProfileModal.tsx:92 | `text-[16px]` | `text-base` |
| web/src/components/ProfileModal.tsx:94 | style `width: big, height: big` | keep: runtime value |
| web/src/components/ProfileModal.tsx:99 | style `color: 'var(--accent)'` | class `text-accent` |
| web/src/components/ProfileModal.tsx:99 | `text-[15px]` | `text-sm` |
| web/src/components/ProfileModal.tsx:102 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ProfileModal.tsx:102 | `text-[13px]` | `text-xs` |
| web/src/components/ProfileModal.tsx:105 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/ProfileModal.tsx:106 | `text-[16px]` | `text-base` |
| web/src/components/ProfileModal.tsx:107 | `text-[15px]` | `text-sm` |
| web/src/components/ProfileModal.tsx:111 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ProfileModal.tsx:111 | `text-[14px]` | `text-ui` |
| web/src/components/ProfileModal.tsx:119 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/ProfileModal.tsx:120 | `text-[16px]` | `text-base` |
| web/src/components/ProfileModal.tsx:121 | `text-[15px]` | `text-sm` |
| web/src/components/ProfileModal.tsx:126 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/ProfileModal.tsx:126 | `text-[14px]` | `text-ui` |
| web/src/components/ProfileModal.tsx:128 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/ProfileModal.tsx:128 | `text-[14px]` | `text-ui` |
| web/src/components/ProfileModal.tsx:131 | style `borderColor: 'var(--line)'` | a class or Tailwind layout utility |
| web/src/components/TeamModal.tsx:65 | `text-[22px]` | `text-heading (18, -4)` |
| web/src/components/TeamModal.tsx:66 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TeamModal.tsx:66 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:71 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TeamModal.tsx:71 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:91 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TeamModal.tsx:91 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:92 | style `color: 'var(--ink)'` | class `text-ink` |
| web/src/components/TeamModal.tsx:92 | `text-[13px]` | `text-xs` |
| web/src/components/TeamModal.tsx:94 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:95 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TeamModal.tsx:99 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:101 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/TeamModal.tsx:101 | `text-[13px]` | `text-xs` |
| web/src/components/TeamModal.tsx:105 | `text-[14px]` | `text-ui` |
| web/src/components/TeamModal.tsx:109 | style `borderTop: '1px solid var(--line)'` | classes `border-t border-line` |
| web/src/components/TeamModal.tsx:110 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/TeamModal.tsx:110 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:60 | `text-[23px]` | `text-title (25, +2)` |
| web/src/components/WorkspaceSettingsModal.tsx:62 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:62 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:69 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:69 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:76 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:76 | `text-[13px]` | `text-xs` |
| web/src/components/WorkspaceSettingsModal.tsx:78 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:85 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:86 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:86 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:87 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:87 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:90 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:92 | style `background: 'var(--hover-row)', color: 'var(--ink-` | class `bg-surface-muted` (+ text colour class) |
| web/src/components/WorkspaceSettingsModal.tsx:92 | `text-[12px]` | `text-2xs` |
| web/src/components/WorkspaceSettingsModal.tsx:93 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:93 | `text-[13px]` | `text-xs` |
| web/src/components/WorkspaceSettingsModal.tsx:94 | style `height: 26, padding: '0 8px'` | a class or Tailwind layout utility |
| web/src/components/WorkspaceSettingsModal.tsx:100 | `text-[14px]` | `text-ui` |
| web/src/components/WorkspaceSettingsModal.tsx:106 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:106 | `text-[13px]` | `text-xs` |
| web/src/components/WorkspaceSettingsModal.tsx:111 | `text-[13px]` | `text-xs` |
| web/src/components/WorkspaceSettingsModal.tsx:112 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |
| web/src/components/WorkspaceSettingsModal.tsx:113 | style `height: 26, padding: '0 8px'` | a class or Tailwind layout utility |
| web/src/components/WorkspaceSettingsModal.tsx:119 | style `color: '#E01E5A'` | class `text-danger` |
| web/src/components/WorkspaceSettingsModal.tsx:121 | style `color: 'var(--ink-muted)'` | class `text-ink-muted` |

## Shared pieces (53)

| Where | What | Becomes |
| --- | --- | --- |
| web/src/theme.css:22 | `body` #fff | `var(--surface)` / --white |
| web/src/theme.css:22 | `body` font-size 16px | `var(--text-base)` |
| web/src/theme.css:100 | `.icon-btn` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:100 | `.icon-btn` radius 4px | `var(--r-sm)` |
| web/src/theme.css:101 | `.icon-btn:hover` #F0F0F0 | `var(--surface-hover)` |
| web/src/theme.css:107 | `.field` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:107 | `.field` #fff | `var(--surface)` / --white |
| web/src/theme.css:107 | `.field` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:107 | `.field` radius 4px | `var(--r-sm)` |
| web/src/theme.css:108 | `.field:focus` shadow `0 0 0 1px var(--accent)` | `var(--ring)` |
| web/src/theme.css:109 | `.btn` #BBBABB | `var(--line-strong)` |
| web/src/theme.css:109 | `.btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:109 | `.btn` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:109 | `.btn` radius 4px | `var(--r-sm)` |
| web/src/theme.css:110 | `.btn.primary` #007A5A | `var(--success)` |
| web/src/theme.css:110 | `.btn.primary` #fff | `var(--surface)` / --white |
| web/src/theme.css:110 | `.btn.primary` #007A5A | `var(--success)` |
| web/src/theme.css:110 | `.btn.danger` #E01E5A | `var(--danger)` |
| web/src/theme.css:112 | `.tab` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:114 | `from` #FFE58A | `var(--highlight-flash)` |
| web/src/theme.css:160 | `.btn.small` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:293 | `.chip` font-size 13px | `var(--text-xs)` |
| web/src/theme.css:293 | `.chip` radius 999px | `var(--r-pill)` |
| web/src/theme.css:314 | `.provider-badge` #fff | `var(--surface)` / --white |
| web/src/theme.css:314 | `.provider-badge` #fff | `var(--surface)` / --white |
| web/src/theme.css:314 | `.provider-badge` radius 4px | `var(--r-sm)` |
| web/src/theme.css:315 | `.provider-logo` radius 4px | `var(--r-sm)` |
| web/src/theme.css:421 | `.ctx-menu` #fff | `var(--surface)` / --white |
| web/src/theme.css:421 | `.ctx-menu` font-size 15px | `var(--text-sm)` |
| web/src/theme.css:421 | `.ctx-menu` radius 8px | `var(--r-md)` |
| web/src/theme.css:421 | `.ctx-menu` shadow `0 8px 24px rgba(0,0,0,.2)` | `var(--shadow-pop)` |
| web/src/theme.css:423 | `.ctx-item.active` #fff | `var(--surface)` / --white |
| web/src/theme.css:424 | `.ctx-item.danger` #E01E5A | `var(--danger)` |
| web/src/theme.css:425 | `.ctx-item.danger.active` #E01E5A | `var(--danger)` |
| web/src/theme.css:425 | `.ctx-item.danger.active` #fff | `var(--surface)` / --white |
| web/src/theme.css:426 | `.ctx-item:disabled` #A0A0A0 | `var(--ink-faint)` |
| web/src/theme.css:433 | `.ctx-toast` #1D1C1D | `var(--ink)` |
| web/src/theme.css:433 | `.ctx-toast` #fff | `var(--surface)` / --white |
| web/src/theme.css:433 | `.ctx-toast` font-size 14px | `var(--text-ui)` |
| web/src/theme.css:433 | `.ctx-toast` radius 8px | `var(--r-md)` |
| web/src/theme.css:433 | `.ctx-toast` shadow `0 4px 12px rgba(0,0,0,.25)` | `var(--shadow-pop)` |
| web/src/theme.css:434 | `.more-btn` #fff | `var(--surface)` / --white |
| web/src/theme.css:434 | `.more-btn` radius 6px | `var(--r-md)` (+2px) |
| web/src/theme.css:514 | `::-webkit-scrollbar-thumb` radius 8px | `var(--r-md)` |
| web/src/components/Avatar.tsx:16 | style `...style, background: tpl.color` | keep: runtime value |
| web/src/components/Avatar.tsx:18 | style `...style, background: tpl.color, color: '#fff', fo` | keep: runtime value |
| web/src/components/Avatar.tsx:29 | agent placeholder colours | keep: data (allowlisted) |
| web/src/components/Avatar.tsx:35 | agent placeholder colours | keep: data (allowlisted) |
| web/src/components/Avatar.tsx:55 | style `width: box, height: box` | keep: runtime value |
| web/src/components/Avatar.tsx:68 | style `width: size, height: size` | keep: runtime value |
| web/src/components/Avatar.tsx:78 | style `...style, background: placeholderColor(agent.id), ` | keep: runtime value |
| web/src/components/Icon.tsx:67 | colour #3F0E40 | `var(--rail-bg)` |
| web/src/components/Icon.tsx:76 | style `flexShrink: 0` | a class or Tailwind layout utility |

