# Stage 46 style audit

Baseline `4bd5989` after the December 4 feedback branches merged. This audit uses committed source so counts are reproducible. The December 5 modal close fix is a separate change. Reuse its close control and its 12px inset when migrating modal headers.

## Findings and decisions

Inspected 100 tracked frontend source files (72 TSX, 3 CSS, plus TypeScript support and the HTML entry). PostCSS parsed declarations and selectors. The TypeScript parser collected JSX controls, literal sizes and style props. The appendices group identical values and point to the original lines. CSS-only pseudo-elements, dynamically assembled classes and structurally styled controls need call-site inspection before deletion.

| Finding | Recount |
| --- | ---: |
| CSS classes declared | 554 |
| CSS classes referenced literally by at most one TSX file | 476 |
| CSS declarations with candidate literal design values | 1,568 |
| CSS spacing declaration occurrences | 585 |
| Distinct raw shadow declarations | 11 |
| Native JSX buttons, including motion buttons | 282 |
| Native buttons outside .btn, .icon-btn and .link-btn | 102 |
| Native JSX inputs / textareas / selects | 38 / 13 / 0 |
| JSX inline style props, including runtime values | 39 |

- **Reuse the existing palette, type scale, radii and elevation.** Body and control text use the text scale. Template emoji, avatar initials, decorative icons and counters inherit the geometry of their components. Move them to those components before changing their sizes. Use the frame RGB channel token for translucent frame fills. Photo badges, the image lightbox and the file panel have distinct contrast and scrim needs. Merge duplicate black photo-action fills and keep lightbox treatment legible in all themes.
- **Create the approved spacing scale** from 4, 6, 8, 10, 12, 16, 20, 24 and 32px in the token CSS. Existing matching Tailwind utilities can keep their names when wired to the same scale. Snap 3/5/7/9/14/18/22/28px visual spacing to the nearest agreed step after checking dense groups. Preserve 1px dividers and seams, subpixel optical alignment, fixed layout footprints, grid percentages, content widths, breakpoints and calculated runtime dimensions where the visual role requires the exact value. Add a layout role only if already shared. Avoid changing the default Tailwind spacing base in ways that silently resize the page.
- **Merge Button and IconButton** onto the current text, link, primary, destructive and compact variants. Migrate custom icon controls through frame, photo, composite and toolbar variants. Keep genuine links as anchors and preserve advanced composites such as menu items, drag targets, row actions, disclosure headers and keyboard-managed picker items. Those can share button styling without flattening their behavior.
- **Merge TextField and TextArea** onto the existing field classes. Reuse `Select.tsx` for the current custom selection pattern. Preserve native file, checkbox and radio affordances and TipTap editing. Keep special focus wrappers for inline edits, segmented selection, URL entry and file pickers.
- **Merge Tabs, Pill and Card** onto existing classes. Keep task drag/drop, dialog focus management, template selection, radio semantics and layout wrappers in the feature layer. Use Card framing across Home, Agents, Activity and task cards. Embed buttons inside informational cards only where the card itself is a noninteractive container.
- **Reuse existing shared pieces** including Modal/ModalHead, SettingsModal, Avatar, Icon, Select, Skeleton, Tooltip, DialogHost, popover/menu, and the radio/segment keyboard helper. Settle styling ownership before consolidating classes, then remove CSS only after reference and render checks. Keep the modal close fix on its shared path.
- **Guard the new rules with existing design tests.** Walk CSS declarations, theme boundaries, media queries and TSX with their parsers. Reject new visual literals in authored CSS, static inline styles and raw control markup with narrow exceptions for named compound primitives and native inputs. Cover both a violation and each allowed context. Keep the current theme contrast and motion/gradient checks. Raw fixed RGB on themed components needs the same protection as hex.
- **Visual baseline.** Capture default and long/overflow states for Home, Chat (channel and DM, including composer actions, attachment viewer, approval and tool rows), Agents (explore, create, edit, profile), Tasks (board, list and detail), Activity, and the open modals and settings panels. Compare at 1024px and 1600px in all seven themes. Confirm keyboard, selection, disabled, drag and scroll behavior in their normal flows. Use an isolated data directory and fixtures for rare visual states.

## CSS literal inventory

Baseline token blocks and token declarations in `@theme` are definition sites. Existing token references are recorded only where the same declaration contains a candidate literal. A decision can apply to several selectors sharing a value. Keep native layout constants where a substitution would change the intended grid, stacking or overflow behavior.

| Property | Value | Decision | Baseline locations |
| --- | --- | --- | --- |
| `--act-bg` | `linear-gradient(180deg, var(--purple-50) 0%, var(--purple-200) 100%) fixed` | Merge shared gradient in the token definitions; keep Motion checks | theme.css:842 |
| `--task-gutter` | `16px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:782 |
| `--task-gutter` | `max(32px, calc((100% - 1180px) / 2 + 32px))` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:781 |
| `-webkit-mask-image` | `linear-gradient(105deg, transparent 32%, black 50%, transparent 68%)` | Keep fade-mask geometry; define with its effect | index.css:113 |
| `-webkit-mask-image` | `linear-gradient(to bottom, black 55%, transparent)` | Keep fade-mask geometry; define with its effect | theme.css:1005 |
| `-webkit-mask-position` | `-50% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:115 |
| `-webkit-mask-position` | `150% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:115 |
| `-webkit-mask-size` | `250% 100%` | Keep local geometry, data or state; reuse tokens for style within it | index.css:113 |
| `animation-delay` | `.3s` | Reuse motion tokens; keep local keyframe geometry | theme.css:671 |
| `animation-delay` | `.15s` | Reuse motion tokens; keep local keyframe geometry | theme.css:671 |
| `animation-duration` | `2.4s` | Reuse motion tokens; keep local keyframe geometry | index.css:131 |
| `animation` | `dot 1.2s infinite ease-in-out` | Reuse motion tokens; keep local keyframe geometry | theme.css:670 |
| `animation` | `flash 1.2s ease-out` | Reuse motion tokens; keep local keyframe geometry | theme.css:660 |
| `animation` | `imp-shimmer 1.2s linear infinite` | Reuse motion tokens; keep local keyframe geometry | index.css:210 |
| `animation` | `portrait-breathe 2.4s ease-in-out infinite alternate` | Reuse motion tokens; keep local keyframe geometry | index.css:111 |
| `animation` | `portrait-shine 1.8s ease-in-out infinite` | Reuse motion tokens; keep local keyframe geometry | index.css:113 |
| `animation` | `pulse 1.6s ease-in-out infinite` | Reuse motion tokens; keep local keyframe geometry | theme.css:674 |
| `animation` | `skel-shimmer 1.4s linear infinite` | Reuse motion tokens; keep local keyframe geometry | theme.css:327 |
| `animation` | `spin .8s linear infinite` | Reuse motion tokens; keep local keyframe geometry | index.css:129 |
| `aspect-ratio` | `2 / 3` | Keep local geometry, data or state; reuse tokens for style within it | index.css:90, 123 |
| `background-image` | `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2362596A' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:631 |
| `background-position` | `-200% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:211; theme.css:355 |
| `background-position` | `50% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:165; theme.css:715 |
| `background-position` | `50% 41%` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:719 |
| `background-position` | `200% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:211; theme.css:355 |
| `background-position` | `right 12px center` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:631 |
| `background-size` | `16px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:631 |
| `background-size` | `150% auto` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:719 |
| `background-size` | `200% 100%` | Keep local geometry, data or state; reuse tokens for style within it | index.css:210; theme.css:327, 332 |
| `background-size` | `250% auto` | Keep local geometry, data or state; reuse tokens for style within it | index.css:165; theme.css:715 |
| `background` | `color-mix(in srgb, var(--accent) 33%, transparent)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:809 |
| `background` | `color-mix(in srgb, var(--yellow) 33%, transparent)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:808 |
| `background` | `linear-gradient(90deg, rgb(var(--frame) / .08) 25%, rgb(var(--frame) / .16) 50%, rgb(var(--frame) / .08) 75%)` | Merge shared gradient in the token definitions; keep Motion checks | theme.css:332 |
| `background` | `linear-gradient(90deg, var(--surface-hover) 25%, var(--surface-muted) 50%, var(--surface-hover) 75%)` | Merge shared gradient in the token definitions; keep Motion checks | theme.css:327 |
| `background` | `linear-gradient(90deg, var(--surface-pressed) 25%, var(--surface-hover) 50%, var(--surface-pressed) 75%)` | Merge shared gradient in the token definitions; keep Motion checks | index.css:210 |
| `background` | `linear-gradient(currentColor, currentColor) 0 100% / 100% 1px no-repeat` | Keep authored underline effect; use stroke token | theme.css:460 |
| `background` | `oklch(from var(--tip-surface) .35 min(c, .12) h)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:385 |
| `background` | `rgb(var(--frame) / .2)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1117 |
| `background` | `rgb(var(--frame) / .3)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:413 |
| `background` | `rgb(var(--frame) / .4)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:602 |
| `background` | `rgb(var(--frame) / .5)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:412, 1205 |
| `background` | `rgb(var(--frame) / .8)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:414 |
| `background` | `rgb(var(--frame) / .12)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:417 |
| `background` | `rgb(var(--frame) / .14)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:376 |
| `background` | `rgb(var(--frame) / .16)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:915 |
| `background` | `rgb(var(--frame) / .18)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:379; theme.css:425, 476 |
| `background` | `rgb(var(--frame) / .24)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:377 |
| `background` | `rgb(var(--frame) / .25)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:924 |
| `background` | `rgb(var(--frame) / .28)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:681, 1204 |
| `background` | `rgb(var(--frame) / .55)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:415 |
| `background` | `rgb(var(--glass) / .7)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:393 |
| `background` | `rgb(var(--glass) / .55)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:856 |
| `background` | `rgb(var(--glass) / .85)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:857 |
| `background` | `rgb(var(--scroll) / .25)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1202 |
| `background` | `rgb(var(--scroll) / .45)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1203 |
| `background` | `rgba(0,0,0,.25)` | Reuse theme role or create a shared overlay role where the scrim is distinct | theme.css:1176 |
| `background` | `rgba(0,0,0,.65)` | Reuse theme role or create a shared overlay role where the scrim is distinct | theme.css:522, 711 |
| `background` | `rgba(0,0,0,.86)` | Reuse theme role or create a shared overlay role where the scrim is distinct | theme.css:1169 |
| `background` | `rgba(255,255,255,.14)` | Reuse theme role or create a shared overlay role where the scrim is distinct | theme.css:1173 |
| `background` | `var(--white)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:526, 1170, 1182 |
| `border-bottom` | `1px solid var(--line-soft)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:820 |
| `border-bottom` | `1px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:648, 816, 819, 844, 873, 1178 |
| `border-bottom` | `1px solid var(--sb-border)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:419 |
| `border-bottom` | `2px solid transparent` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:645, 845 |
| `border-color` | `color-mix(in srgb, currentColor 40%, transparent)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:410 |
| `border-color` | `rgb(var(--frame) / .5)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:681 |
| `border-left-width` | `4px` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:689 |
| `border-left` | `1px solid var(--line-soft)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:354, 432 |
| `border-left` | `1px solid var(--line-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:754 |
| `border-left` | `1px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:97; theme.css:821 |
| `border-left` | `2px solid var(--warn-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:328 |
| `border-left` | `4px solid var(--accent)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:938 |
| `border-left` | `4px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:489, 510 |
| `border-left` | `4px solid var(--warn)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:960 |
| `border-radius` | `4px 14px 14px 14px` | Reuse theme radius scale (4 / 8 / 12 / pill) | theme.css:667 |
| `border-radius` | `50%` | Reuse theme radius scale (4 / 8 / 12 / pill) | index.css:129, 256; theme.css:522, 548, 670, 807, 812, 866, 937 |
| `border-radius` | `999px` | Reuse --r-pill | index.css:402 |
| `border-right` | `1px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:581, 842 |
| `border-top` | `1px solid var(--line-soft)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:302, 312, 360, 365, 438; theme.css:618, 891, 976 |
| `border-top` | `1px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:73, 83, 119, 137, 262; theme.css:446, 563, 580, 590, 686, 730, 747, 1193 |
| `border-top` | `1px solid var(--purple-300)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:854 |
| `border-width` | `2px` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:410 |
| `border` | `1.5px dashed var(--line-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:812 |
| `border` | `1.5px solid var(--line-dashed)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:213 |
| `border` | `1.5px solid var(--line-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:367 |
| `border` | `1.5px solid var(--surface)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:919 |
| `border` | `1.5px solid var(--white)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:711 |
| `border` | `1px dashed var(--line-dashed)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:828, 1044 |
| `border` | `1px solid rgb(var(--frame) / .18)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:679 |
| `border` | `1px solid rgb(var(--frame) / .22)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:376 |
| `border` | `1px solid rgb(var(--frame) / .35)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:416 |
| `border` | `1px solid transparent` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:341; theme.css:822 |
| `border` | `1px solid var(--accent-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:381; theme.css:693, 1043 |
| `border` | `1px solid var(--danger-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:935 |
| `border` | `1px solid var(--gray-600)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:503 |
| `border` | `1px solid var(--line-soft)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:331 |
| `border` | `1px solid var(--line-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:101, 150, 402; theme.css:626, 635, 752, 962 |
| `border` | `1px solid var(--line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:89, 95, 118, 165, 191, 199, 227, 260; theme.css:429, 485, 486, 490, 500, 502, 511, 513, 517, 518, 520, 526, 530, 535, 539, 560, 616, 620, 656, 685, 691, 713, 735, 741, 799, 826, 856, 938, 940, 958, 965, 981, 1004, 1034, 1059, 1072, 1077, 1095, 1102, 1152, 1158, 1187, 1208, 1211 |
| `border` | `1px solid var(--purple-200)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:393 |
| `border` | `1px solid var(--purple-300)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:855 |
| `border` | `1px solid var(--stage-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:908 |
| `border` | `1px solid var(--success-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:347; theme.css:939 |
| `border` | `1px solid var(--warn-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:950, 1131 |
| `border` | `1px solid var(--warn)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:689 |
| `border` | `2px solid` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:807 |
| `border` | `2px solid transparent` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:694, 791 |
| `border` | `2px solid var(--line-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:727 |
| `border` | `2px solid var(--rail-bg)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:833 |
| `border` | `2px solid var(--surface)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:256, 322; theme.css:664 |
| `border` | `3px solid var(--accent-line)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:129 |
| `border` | `5px solid var(--accent)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:728 |
| `bottom` | `-2px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:340 |
| `bottom` | `-3px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:256, 322; theme.css:919 |
| `bottom` | `-12px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1101 |
| `bottom` | `8px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:867 |
| `bottom` | `24px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:879 |
| `bottom` | `28px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1094 |
| `bottom` | `calc(100% + 6px)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:517, 530, 539 |
| `box-shadow` | `-8px 0 24px rgba(0,0,0,.15)` | Reuse modal elevation; compare on all themes | theme.css:1177 |
| `box-shadow` | `0 0 0 1px var(--ink)` | Reuse focus/selected ring tokens or compose an inset variant | theme.css:504, 963 |
| `box-shadow` | `0 0 0 1px var(--line-strong) inset` | Reuse focus/selected ring tokens or compose an inset variant | theme.css:988 |
| `box-shadow` | `0 0 0 2px var(--surface)` | Merge surface halo by role; preserve 2px and 3px variants | theme.css:931 |
| `box-shadow` | `0 0 0 2px var(--surface), 0 0 0 4px var(--accent)` | Merge surface halo by role; preserve 2px and 3px variants | theme.css:441 |
| `box-shadow` | `0 0 0 3px var(--surface)` | Merge surface halo by role; preserve 2px and 3px variants | theme.css:656 |
| `box-shadow` | `inset 0 0 0 1px var(--accent)` | Reuse focus/selected ring tokens or compose an inset variant | theme.css:1106 |
| `box-shadow` | `inset 0 0 0 1px var(--brand)` | Reuse focus/selected ring tokens or compose an inset variant | theme.css:858 |
| `box-shadow` | `inset 0 0 0 2px var(--accent)` | Reuse focus/selected ring tokens or compose an inset variant | theme.css:435 |
| `box-shadow` | `inset 3px 0 0 var(--accent)` | Reuse existing elevation or merge a shared state treatment | theme.css:688 |
| `color` | `rgb(var(--frame) / .7)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:399, 416 |
| `color` | `rgb(var(--frame) / .8)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:676 |
| `color` | `rgb(var(--frame) / .75)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:680, 682 |
| `color` | `rgb(var(--frame) / .85)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:914 |
| `color` | `var(--white)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:223, 348; theme.css:522, 639, 711, 755, 767, 833, 836, 848, 1021, 1056, 1057, 1081, 1171, 1172, 1174 |
| `column-gap` | `8px` | Reuse spacing scale (8→8) | theme.css:477 |
| `column-gap` | `10px` | Reuse spacing scale (10→10) | theme.css:856 |
| `column-gap` | `12px` | Reuse spacing scale (12→12) | index.css:245 |
| `filter` | `saturate(4) brightness(1.05) drop-shadow(0 0 6px var(--accent-bright-soft))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:113 |
| `flex-basis` | `100%` | Keep local layout constraint; use shared size where the same role repeats | index.css:263 |
| `flex` | `0 0 clamp(240px, 30%, 340px)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:425 |
| `flex` | `0 0 clamp(260px, min(34%, calc((100vh - 310px) * 2 / 3)), 380px)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:77 |
| `flex` | `1 1 100%` | Keep local geometry, data or state; reuse tokens for style within it | index.css:83 |
| `flex` | `1 1 180px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:338 |
| `font-size` | `13px` | Reuse `--text-xs` | theme.css:1090 |
| `font-size` | `16px` | Merge as icon/avatar sizing, separate from text scale | index.css:170, 326 |
| `font-size` | `17px` | Merge as icon/avatar sizing, separate from text scale | index.css:161 |
| `font-size` | `18px` | Merge as icon/avatar sizing, separate from text scale | theme.css:402 |
| `font-size` | `20px` | Merge as icon/avatar sizing, separate from text scale | theme.css:531 |
| `font-size` | `22px` | Merge as icon/avatar sizing, separate from text scale | index.css:160 |
| `font-size` | `23px` | Merge as icon/avatar sizing, separate from text scale | theme.css:482 |
| `font-size` | `34px` | Merge as icon/avatar sizing, separate from text scale | index.css:162 |
| `font-size` | `44px` | Merge as icon/avatar sizing, separate from text scale | index.css:163 |
| `font-weight` | `400` | Reuse typography weight utility (400 / 700 / 900) | index.css:100, 370; theme.css:386, 483, 583, 608, 748, 768, 984, 1058, 1059 |
| `font-weight` | `700` | Reuse typography weight utility (400 / 700 / 900) | index.css:94, 95, 118, 127, 142, 159, 227, 237, 254, 337, 347, 355, 359, 369, 376, 402, 434, 440, 445; theme.css:381, 457, 515, 535, 552, 562, 570, 607, 635, 645, 658, 737, 741, 753, 776, 804, 816, 825, 833, 834, 836, 845, 855, 860, 895, 932, 933, 948, 949, 969, 970, 981, 998, 1014, 1045, 1050, 1067, 1094, 1152, 1165, 1171, 1188 |
| `font-weight` | `900` | Reuse typography weight utility (400 / 700 / 900) | index.css:50, 60, 160, 166, 178, 193, 207, 235, 239, 253, 280, 309, 317, 356, 367, 379, 387, 418, 428, 435, 449; theme.css:421, 567, 575, 591, 725, 731, 819, 822, 827, 848, 861, 1008, 1190, 1191 |
| `gap` | `0 12px` | Reuse spacing scale (12→12) | theme.css:814 |
| `gap` | `1px` | Reuse spacing scale (1→4) | index.css:204; theme.css:410, 1019 |
| `gap` | `2px` | Reuse spacing scale (2→4) | index.css:139, 177, 310, 407, 445; theme.css:399, 473, 529, 530, 543, 547, 581, 650, 893, 971, 1102, 1135, 1136, 1158 |
| `gap` | `2px 8px` | Reuse spacing scale (2→4, 8→8) | index.css:261, 334 |
| `gap` | `3px` | Reuse spacing scale (3→4) | index.css:331, 379; theme.css:669 |
| `gap` | `4px` | Reuse spacing scale (4→4) | index.css:95, 100, 222, 303, 340, 450; theme.css:775, 844, 912, 1028, 1047, 1050 |
| `gap` | `4px 16px` | Reuse spacing scale (4→4, 16→16) | index.css:302 |
| `gap` | `5px` | Reuse spacing scale (5→4) | index.css:199, 299; theme.css:535 |
| `gap` | `6px` | Reuse spacing scale (6→6) | index.css:58, 118, 127, 175, 192, 195, 226, 248, 355, 400, 420; theme.css:421, 472, 492, 498, 517, 639, 667, 762, 774, 845, 850, 921, 927, 966, 1007, 1064, 1078, 1139, 1210, 1213 |
| `gap` | `8px` | Reuse spacing scale (8→8) | index.css:61, 94, 150, 156, 176, 238, 292, 308, 316, 329, 335, 347, 349, 392, 405, 418, 421, 422, 427, 444; theme.css:358, 419, 463, 501, 523, 567, 598, 607, 621, 633, 649, 706, 722, 734, 741, 747, 776, 797, 798, 819, 849, 935, 941, 953, 961, 998, 1006, 1010, 1013, 1132, 1157, 1178, 1209, 1214 |
| `gap` | `8px 10px` | Reuse spacing scale (8→8, 10→10) | theme.css:824 |
| `gap` | `8px 14px` | Reuse spacing scale (8→8, 14→12) | index.css:180 |
| `gap` | `10px` | Reuse spacing scale (10→10) | index.css:99, 140, 171, 235, 393; theme.css:357, 405, 540, 662, 723, 735, 843, 958, 1001, 1043, 1084, 1128, 1131, 1133, 1150, 1161, 1211 |
| `gap` | `12px` | Reuse spacing scale (12→12) | index.css:49, 59, 122, 146, 185, 219, 246, 313, 341, 365, 399; theme.css:432, 595, 617, 733, 887, 891, 968, 975, 987, 1171, 1208 |
| `gap` | `14px` | Reuse spacing scale (14→12) | index.css:174, 186; theme.css:991 |
| `gap` | `16px` | Reuse spacing scale (16→16) | index.css:398, 415; theme.css:558, 571, 648, 783, 1023, 1044, 1109, 1146 |
| `gap` | `20px` | Reuse spacing scale (20→20) | index.css:77, 305, 424 |
| `gap` | `24px` | Reuse spacing scale (24→24) | index.css:62, 282, 423, 442; theme.css:703 |
| `grid-template-columns` | `1fr` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:743, 1149 |
| `grid-template-columns` | `36px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:856 |
| `grid-template-columns` | `38% minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:597 |
| `grid-template-columns` | `44px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:477 |
| `grid-template-columns` | `96px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:824 |
| `grid-template-columns` | `180px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1133 |
| `grid-template-columns` | `208px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:580 |
| `grid-template-columns` | `minmax(0, 1fr)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:172; theme.css:789 |
| `grid-template-columns` | `minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:284; theme.css:872, 910 |
| `grid-template-columns` | `minmax(0,1fr) 84px 150px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:815 |
| `grid-template-columns` | `minmax(0,1fr) 96px 170px 170px 96px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:814 |
| `grid-template-columns` | `minmax(0,1fr) auto` | Keep local geometry, data or state; reuse tokens for style within it | index.css:442 |
| `grid-template-columns` | `minmax(0,1fr) minmax(260px,320px)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:282 |
| `grid-template-columns` | `minmax(0,40%) minmax(0,1fr) 64px 80px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:301 |
| `grid-template-columns` | `minmax(0,140px) 120px minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1128 |
| `grid-template-columns` | `minmax(0,180px) minmax(0,1fr) 64px 80px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:887 |
| `grid-template-columns` | `minmax(300px, 380px) minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:838 |
| `grid-template-columns` | `repeat(2, minmax(0, 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:171; theme.css:786 |
| `grid-template-columns` | `repeat(2, minmax(0,1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:360, 459; theme.css:571, 722, 734 |
| `grid-template-columns` | `repeat(3, minmax(0,1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:357 |
| `grid-template-columns` | `repeat(4, minmax(0,1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:351; theme.css:595 |
| `grid-template-columns` | `repeat(4, minmax(200px, 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:783 |
| `grid-template-columns` | `repeat(8, 32px)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:530 |
| `grid-template-columns` | `repeat(auto-fill, minmax(104px, 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:122 |
| `grid-template-columns` | `repeat(auto-fill, minmax(170px, 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:245, 246 |
| `grid-template-columns` | `repeat(auto-fill, minmax(240px, 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:219 |
| `grid-template-columns` | `repeat(auto-fill, minmax(max(280px, calc((100% - 12px) / 2)), 1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:185 |
| `grid-template-columns` | `repeat(auto-fit, minmax(112px,1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:176 |
| `grid-template-columns` | `repeat(var(--cells), minmax(0,1fr))` | Keep local geometry, data or state; reuse tokens for style within it | index.css:431 |
| `grid-template-rows` | `minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | index.css:274; theme.css:580, 910, 1146 |
| `grid-template-rows` | `minmax(0,40%) minmax(0,1fr)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:872 |
| `height` | `1px` | Merge with repeated control, avatar, icon or spacing size | theme.css:1093, 1151 |
| `height` | `2px` | Merge with repeated control, avatar, icon or spacing size | theme.css:340 |
| `height` | `3px` | Merge into role-matched size; compare before and after | theme.css:412, 805 |
| `height` | `4px` | Merge with repeated control, avatar, icon or spacing size | index.css:361 |
| `height` | `6px` | Merge with repeated control, avatar, icon or spacing size | theme.css:601, 670, 1129 |
| `height` | `8px` | Merge with repeated control, avatar, icon or spacing size | theme.css:467, 584, 866, 888, 937, 1199 |
| `height` | `10px` | Merge with repeated control, avatar, icon or spacing size | theme.css:807 |
| `height` | `12px` | Merge with repeated control, avatar, icon or spacing size | index.css:256, 322; theme.css:606 |
| `height` | `14px` | Merge into role-matched size; compare before and after | index.css:410; theme.css:603 |
| `height` | `16px` | Merge with repeated control, avatar, icon or spacing size | index.css:210; theme.css:727, 1215 |
| `height` | `18px` | Merge into role-matched size; compare before and after | theme.css:522, 546, 833, 836, 848, 1020 |
| `height` | `20px` | Merge with repeated control, avatar, icon or spacing size | index.css:128, 213, 348 |
| `height` | `20rem` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1143 |
| `height` | `22px` | Merge into role-matched size; compare before and after | index.css:409; theme.css:711, 913, 1116 |
| `height` | `24px` | Merge with repeated control, avatar, icon or spacing size | index.css:129, 237, 388, 402; theme.css:475, 868, 1064, 1122, 1124 |
| `height` | `26px` | Merge into role-matched size; compare before and after | index.css:96, 257, 367, 376; theme.css:535, 759, 972 |
| `height` | `28px` | Merge with repeated control, avatar, icon or spacing size | index.css:394; theme.css:424, 463, 470, 548, 550, 552, 664, 750, 981, 1095 |
| `height` | `30px` | Merge into role-matched size; compare before and after | index.css:161, 227; theme.css:549, 679, 753 |
| `height` | `32px` | Merge with repeated control, avatar, icon or spacing size | theme.css:464, 531, 635, 817, 895 |
| `height` | `34px` | Merge into role-matched size; compare before and after | index.css:150; theme.css:914 |
| `height` | `36px` | Merge with repeated control, avatar, icon or spacing size | index.css:320; theme.css:416, 742, 760, 776, 1163, 1172 |
| `height` | `38px` | Merge into role-matched size; compare before and after | index.css:154; theme.css:816 |
| `height` | `40px` | Merge with repeated control, avatar, icon or spacing size | index.css:61, 101, 160, 241, 243, 292, 422; theme.css:623, 780 |
| `height` | `42px` | Merge into role-matched size; compare before and after | theme.css:402 |
| `height` | `44px` | Merge with repeated control, avatar, icon or spacing size | index.css:68, 79, 252; theme.css:410, 482, 1112 |
| `height` | `48px` | Merge with repeated control, avatar, icon or spacing size | theme.css:820, 1171 |
| `height` | `49px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:419 |
| `height` | `56px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:843 |
| `height` | `64px` | Keep local layout constraint; use shared size where the same role repeats | index.css:162; theme.css:520, 1174 |
| `height` | `88px` | Keep local layout constraint; use shared size where the same role repeats | index.css:163, 191 |
| `height` | `90vh` | Keep local layout constraint; use shared size where the same role repeats | theme.css:744 |
| `height` | `100%` | Keep local layout constraint; use shared size where the same role repeats | index.css:92, 110, 124, 248, 271, 362; theme.css:472, 521, 613, 889, 1130, 1177 |
| `height` | `112px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:597 |
| `height` | `160px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:526 |
| `height` | `min(85vh, 720px)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:579 |
| `inset` | `85% 0 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:93 |
| `left` | `8px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:976 |
| `left` | `11px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:677 |
| `left` | `12px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:912, 1175 |
| `left` | `50%` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:685, 953, 1094 |
| `left` | `calc(100% + 6px)` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:879 |
| `letter-spacing` | `.02em` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:969 |
| `letter-spacing` | `.04em` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:159, 379, 387; theme.css:731 |
| `letter-spacing` | `2px` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:170 |
| `line-height` | `0` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:321; theme.css:439, 877, 918 |
| `line-height` | `1` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:326, 379; theme.css:440, 531, 833, 1020, 1105 |
| `line-height` | `1.1` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:435 |
| `line-height` | `1.2` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:207, 418 |
| `line-height` | `1.3` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:193 |
| `line-height` | `1.4` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:168; theme.css:381 |
| `line-height` | `1.5` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:281, 345; theme.css:1184 |
| `line-height` | `1.6` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:120; theme.css:574, 746 |
| `line-height` | `1.15` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:280 |
| `line-height` | `1.35` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:255; theme.css:544, 804, 935, 970, 1090 |
| `line-height` | `1.45` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:375; theme.css:592, 943, 1043 |
| `line-height` | `1.46` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:484 |
| `line-height` | `1.55` | Reuse text-role rhythm; keep optical tracking or baseline where local | index.css:448; theme.css:1192 |
| `line-height` | `16px` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:862, 1050 |
| `line-height` | `17px` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:855 |
| `line-height` | `18px` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:522, 863, 1059 |
| `line-height` | `20px` | Reuse text-role rhythm; keep optical tracking or baseline where local | theme.css:860, 864 |
| `margin` | `-2px -2px 0` | Reuse spacing scale (-2→-4) | index.css:245 |
| `margin` | `-2px 0` | Reuse spacing scale (-2→-4) | theme.css:805 |
| `margin` | `-2px 16px` | Reuse spacing scale (-2→-4, 16→16) | theme.css:1115 |
| `margin` | `-6px 0 8px 60px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:328 |
| `margin-bottom` | `-4px` | Reuse spacing scale (-4→-4) | theme.css:708 |
| `margin-bottom` | `2px` | Reuse spacing scale (2→4) | theme.css:969 |
| `margin-bottom` | `4px` | Reuse spacing scale (4→4) | theme.css:773, 1074 |
| `margin-bottom` | `6px` | Reuse spacing scale (6→6) | index.css:359; theme.css:570, 856, 968 |
| `margin-bottom` | `8px` | Reuse spacing scale (8→8) | index.css:58; theme.css:410 |
| `margin-bottom` | `10px` | Reuse spacing scale (10→10) | index.css:126, 180; theme.css:966 |
| `margin-bottom` | `12px` | Reuse spacing scale (12→12) | index.css:238, 308, 351 |
| `margin-bottom` | `14px` | Reuse spacing scale (14→12) | index.css:427; theme.css:731 |
| `margin-bottom` | `16px` | Reuse spacing scale (16→16) | index.css:235; theme.css:567 |
| `margin-bottom` | `20px` | Reuse spacing scale (20→20) | index.css:59, 156, 357 |
| `margin-bottom` | `24px` | Reuse spacing scale (24→24) | theme.css:772 |
| `margin-inline` | `-24px` | Reuse spacing scale (-24→-24) | index.css:137 |
| `margin-left` | `-6px` | Reuse spacing scale (-6→-6) | theme.css:657, 822, 930 |
| `margin-left` | `-10px` | Reuse spacing scale (-10→-10) | theme.css:666 |
| `margin-left` | `4px` | Reuse spacing scale (4→4) | index.css:97 |
| `margin-left` | `6px` | Reuse spacing scale (6→6) | theme.css:483, 1067 |
| `margin-left` | `8px` | Reuse spacing scale (8→8) | theme.css:534 |
| `margin-right` | `-6px` | Reuse spacing scale (-6→-6) | theme.css:424 |
| `margin-right` | `4px` | Reuse spacing scale (4→4) | theme.css:548 |
| `margin-right` | `8px` | Reuse spacing scale (8→8) | index.css:300 |
| `margin-right` | `10px` | Reuse spacing scale (10→10) | theme.css:913 |
| `margin-right` | `24px` | Reuse spacing scale (24→24) | theme.css:645 |
| `margin-top` | `-2px` | Reuse spacing scale (-2→-4) | index.css:388 |
| `margin-top` | `1px` | Reuse spacing scale (1→4) | index.css:387; theme.css:863 |
| `margin-top` | `2px` | Reuse spacing scale (2→4) | index.css:214, 319, 356, 358; theme.css:541, 736, 1000 |
| `margin-top` | `3px` | Reuse spacing scale (3→4) | theme.css:499, 545, 864 |
| `margin-top` | `4px` | Reuse spacing scale (4→4) | index.css:246, 297, 419, 436, 448; theme.css:523, 592, 748, 1062 |
| `margin-top` | `6px` | Reuse spacing scale (6→6) | index.css:435; theme.css:1157 |
| `margin-top` | `8px` | Reuse spacing scale (8→8) | index.css:74, 169, 281, 346, 360, 376; theme.css:609, 690, 935, 961, 987, 1209 |
| `margin-top` | `12px` | Reuse spacing scale (12→12) | index.css:302, 420; theme.css:593, 705, 891, 957 |
| `margin-top` | `16px` | Reuse spacing scale (16→16) | index.css:292, 345; theme.css:699, 747 |
| `margin-top` | `20px` | Reuse spacing scale (20→20) | theme.css:569 |
| `margin-top` | `28px` | Reuse spacing scale (28→24) | index.css:282; theme.css:700 |
| `margin` | `0 -4px` | Reuse spacing scale (-4→-4) | index.css:275 |
| `margin` | `0 -12px` | Reuse spacing scale (-12→-12) | index.css:311, 437 |
| `margin` | `0 0 10px` | Reuse spacing scale (10→10) | theme.css:1192 |
| `margin` | `0 6px` | Reuse spacing scale (6→6) | theme.css:546, 602 |
| `margin` | `0 6px 6px 0` | Reuse spacing scale (6→6) | theme.css:908 |
| `margin` | `0 8px 4px` | Reuse spacing scale (8→8, 4→4) | theme.css:463 |
| `margin` | `0 20px 6px` | Reuse spacing scale (20→20, 6→6) | theme.css:1013 |
| `margin` | `0 20px 8px` | Reuse spacing scale (20→20, 8→8) | index.css:386; theme.css:1001 |
| `margin` | `0 20px 24px` | Reuse spacing scale (20→20, 24→24) | theme.css:503, 1208 |
| `margin` | `2px 0` | Reuse spacing scale (2→4) | theme.css:487, 489, 491, 510, 995, 1072 |
| `margin` | `2px 0 6px` | Reuse spacing scale (2→4, 6→6) | theme.css:994 |
| `margin` | `2px 8px 8px` | Reuse spacing scale (2→4, 8→8) | index.css:375 |
| `margin` | `4px -8px 0` | Reuse spacing scale (4→4, -8→-8) | index.css:340 |
| `margin` | `4px 0` | Reuse spacing scale (4→4) | theme.css:496, 500, 511, 689 |
| `margin` | `4px 0 12px` | Reuse spacing scale (4→4, 12→12) | theme.css:1190 |
| `margin` | `4px 0 14px` | Reuse spacing scale (4→4, 14→12) | index.css:95 |
| `margin` | `4px 0 24px` | Reuse spacing scale (4→4, 24→24) | index.css:415 |
| `margin` | `6px` | Reuse spacing scale (6→6) | theme.css:1200 |
| `margin` | `6px 0` | Reuse spacing scale (6→6) | theme.css:446, 485, 490, 1093 |
| `margin` | `6px 0 0` | Reuse spacing scale (6→6) | theme.css:996, 999 |
| `margin` | `6px 0 2px` | Reuse spacing scale (6→6, 2→4) | theme.css:827 |
| `margin` | `6px 0 10px` | Reuse spacing scale (6→6, 10→10) | theme.css:1004 |
| `margin` | `8px 0 6px` | Reuse spacing scale (8→8, 6→6) | index.css:361 |
| `margin` | `12px 0 4px` | Reuse spacing scale (12→12, 4→4) | theme.css:1008 |
| `margin` | `12px 0 8px` | Reuse spacing scale (12→12, 8→8) | index.css:159 |
| `margin` | `14px 0 0` | Reuse spacing scale (14→12) | index.css:392 |
| `margin` | `16px 0` | Reuse spacing scale (16→16) | theme.css:1193 |
| `margin` | `16px 0 4px` | Reuse spacing scale (16→16, 4→4) | theme.css:575 |
| `margin` | `16px 0 6px` | Reuse spacing scale (16→16, 6→6) | theme.css:1191 |
| `margin` | `16px 8px 4px` | Reuse spacing scale (16→16, 8→8, 4→4) | theme.css:470 |
| `margin` | `20px 0 4px` | Reuse spacing scale (20→20, 4→4) | index.css:398 |
| `margin` | `20px 0 8px` | Reuse spacing scale (20→20, 8→8) | theme.css:1190 |
| `margin` | `auto 0 24px` | Reuse spacing scale (24→24) | theme.css:877 |
| `mask-image` | `linear-gradient(105deg, transparent 32%, black 50%, transparent 68%)` | Keep fade-mask geometry; define with its effect | index.css:113 |
| `mask-image` | `linear-gradient(to bottom, black 55%, transparent)` | Keep fade-mask geometry; define with its effect | theme.css:1005 |
| `mask-position` | `-50% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:115 |
| `mask-position` | `150% 0` | Keep local geometry, data or state; reuse tokens for style within it | index.css:115 |
| `mask-size` | `250% 100%` | Keep local geometry, data or state; reuse tokens for style within it | index.css:113 |
| `max-height` | `7.5em` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1005 |
| `max-height` | `8rem` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1149 |
| `max-height` | `12rem` | Keep local layout constraint; use shared size where the same role repeats | theme.css:691 |
| `max-height` | `16rem` | Keep local layout constraint; use shared size where the same role repeats | theme.css:502 |
| `max-height` | `22rem` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1135 |
| `max-height` | `40vh` | Keep local layout constraint; use shared size where the same role repeats | theme.css:506, 1004 |
| `max-height` | `60%` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1001 |
| `max-height` | `90vh` | Keep local layout constraint; use shared size where the same role repeats | index.css:48 |
| `max-height` | `160px` | Keep local layout constraint; use shared size where the same role repeats | index.css:406 |
| `max-height` | `320px` | Keep local layout constraint; use shared size where the same role repeats | index.css:340 |
| `max-height` | `calc(100vh - 60px)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:685 |
| `max-height` | `calc(100vh - 88px)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1170 |
| `max-height` | `calc(100vh - 120px)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:429 |
| `max-width` | `60vw` | Keep local layout constraint; use shared size where the same role repeats | theme.css:676, 685 |
| `max-width` | `100%` | Keep local layout constraint; use shared size where the same role repeats | index.css:181, 197, 253, 299, 303, 335; theme.css:492, 1158, 1170 |
| `max-width` | `200px` | Keep local layout constraint; use shared size where the same role repeats | index.css:300, 336; theme.css:573 |
| `max-width` | `240px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1090 |
| `max-width` | `320px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1067, 1077 |
| `max-width` | `360px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:622, 1187 |
| `max-width` | `640px` | Keep local layout constraint; use shared size where the same role repeats | index.css:281; theme.css:592, 689 |
| `max-width` | `680px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:938, 965, 991, 1072 |
| `max-width` | `1180px` | Keep local layout constraint; use shared size where the same role repeats | index.css:233, 267, 414 |
| `max-width` | `1400px` | Keep local layout constraint; use shared size where the same role repeats | index.css:57 |
| `max-width` | `calc(100% - 32px)` | Keep local layout constraint; use shared size where the same role repeats | index.css:136 |
| `max-width` | `calc(100vw - 32px)` | Keep local layout constraint; use shared size where the same role repeats | index.css:48 |
| `max-width` | `min(280px, calc(100vw - 16px))` | Keep local layout constraint; use shared size where the same role repeats | theme.css:380 |
| `min-height` | `28px` | Merge with repeated control, avatar, icon or spacing size | theme.css:667 |
| `min-height` | `30px` | Merge into role-matched size; compare before and after | theme.css:1078 |
| `min-height` | `48px` | Merge with repeated control, avatar, icon or spacing size | theme.css:506 |
| `min-height` | `60px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:798 |
| `min-height` | `100%` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1184 |
| `min-height` | `150px` | Keep local layout constraint; use shared size where the same role repeats | index.css:248 |
| `min-height` | `170px` | Keep local layout constraint; use shared size where the same role repeats | index.css:220 |
| `min-height` | `400px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:613 |
| `min-width` | `18px` | Merge into role-matched size; compare before and after | theme.css:833, 836, 848 |
| `min-width` | `32px` | Merge with repeated control, avatar, icon or spacing size | theme.css:895 |
| `min-width` | `36px` | Merge with repeated control, avatar, icon or spacing size | theme.css:663 |
| `min-width` | `64px` | Keep local layout constraint; use shared size where the same role repeats | index.css:336 |
| `min-width` | `72px` | Keep local layout constraint; use shared size where the same role repeats | index.css:204 |
| `min-width` | `76px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1028 |
| `min-width` | `96px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:760 |
| `min-width` | `200px` | Keep local layout constraint; use shared size where the same role repeats | index.css:68; theme.css:1077 |
| `opacity` | `.3` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:672 |
| `opacity` | `.4` | Reuse state opacity; check contrast | index.css:114; theme.css:802, 894, 1114 |
| `opacity` | `.5` | Reuse state opacity; check contrast | index.css:106, 344; theme.css:641, 644, 724, 761, 1026 |
| `opacity` | `.6` | Reuse state opacity; check contrast | index.css:183; theme.css:1088, 1160 |
| `opacity` | `.8` | Keep effect/state opacity; use shared contrast-aware fade when applicable | index.css:209 |
| `opacity` | `.35` | Reuse state opacity; check contrast | theme.css:916 |
| `opacity` | `.45` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:673 |
| `opacity` | `.55` | Keep effect/state opacity; use shared contrast-aware fade when applicable | index.css:189, 327; theme.css:927 |
| `opacity` | `.85` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:322, 890 |
| `opacity` | `0` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:343, 350, 354, 362, 363, 364, 373, 494, 1103 |
| `opacity` | `1` | Keep effect/state opacity; use shared contrast-aware fade when applicable | index.css:114, 225, 258; theme.css:344, 474, 495, 672, 869, 928, 1104, 1119, 1123, 1125 |
| `opacity` | `max(70%, var(--fade-min))` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:466 |
| `opacity` | `max(75%, var(--fade-min))` | Keep effect/state opacity; use shared contrast-aware fade when applicable | theme.css:1065 |
| `outline-color` | `var(--white)` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:758 |
| `outline-offset` | `-2px` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:756 |
| `outline-offset` | `-4px` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:758 |
| `outline-offset` | `1px` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:105, 143, 201, 378; theme.css:451, 538, 697, 779, 803, 859, 1038, 1069 |
| `outline-offset` | `2px` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:428, 876 |
| `outline` | `2px solid var(--accent)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:105, 143, 201; theme.css:538, 697, 756, 779, 803, 859, 1038, 1069 |
| `outline` | `2px solid var(--focus-ring, var(--accent))` | Reuse border, divider or focus treatment; keep intentional hairlines | theme.css:451 |
| `outline` | `2px solid var(--sb-text-strong)` | Reuse border, divider or focus treatment; keep intentional hairlines | index.css:378; theme.css:876 |
| `padding-bottom` | `3px` | Reuse spacing scale (3→4) | theme.css:479 |
| `padding-bottom` | `16px` | Reuse spacing scale (16→16) | theme.css:613 |
| `padding-bottom` | `32px` | Reuse spacing scale (32→32) | index.css:62 |
| `padding-bottom` | `40px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:276 |
| `padding-bottom` | `64px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:279 |
| `padding-bottom` | `120px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:65 |
| `padding-inline` | `12px` | Reuse spacing scale (12→12) | theme.css:582 |
| `padding-left` | `12px` | Reuse spacing scale (12→12) | index.css:328; theme.css:489, 510 |
| `padding-left` | `14px` | Reuse spacing scale (14→12) | theme.css:1084 |
| `padding-left` | `22px` | Reuse spacing scale (22→20) | theme.css:487, 509 |
| `padding-left` | `34px` | Reuse spacing scale (34→32) | index.css:263 |
| `padding-right` | `4px` | Reuse spacing scale (4→4) | theme.css:473 |
| `padding-right` | `36px` | Reuse spacing scale (36→32) | theme.css:631 |
| `padding-right` | `40px` | Keep footprint as local layout; reuse spacing tokens for small insets | theme.css:1120 |
| `padding-top` | `3px` | Reuse spacing scale (3→4) | theme.css:479 |
| `padding-top` | `4px` | Reuse spacing scale (4→4) | theme.css:480 |
| `padding-top` | `8px` | Reuse spacing scale (8→8) | index.css:72 |
| `padding-top` | `9px` | Reuse spacing scale (9→8) | theme.css:825, 1214 |
| `padding-top` | `12px` | Reuse spacing scale (12→12) | index.css:302, 360; theme.css:701, 891 |
| `padding-top` | `24px` | Reuse spacing scale (24→24) | index.css:291, 293; theme.css:730 |
| `padding` | `0 2px` | Reuse spacing scale (2→4) | theme.css:515 |
| `padding` | `0 4px` | Reuse spacing scale (4→4) | theme.css:898 |
| `padding` | `0 4px 40px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:275 |
| `padding` | `0 5px` | Reuse spacing scale (5→4) | theme.css:833, 848 |
| `padding` | `0 6px` | Reuse spacing scale (6→6) | index.css:331; theme.css:836, 895 |
| `padding` | `0 8px` | Reuse spacing scale (8→8) | index.css:340; theme.css:814 |
| `padding` | `0 8px 0 9px` | Reuse spacing scale (8→8, 9→8) | theme.css:535 |
| `padding` | `0 8px 0 12px` | Reuse spacing scale (8→8, 12→12) | index.css:97 |
| `padding` | `0 10px` | Reuse spacing scale (10→10) | index.css:150, 237, 325, 376; theme.css:750, 759, 944 |
| `padding` | `0 10px 0 8px` | Reuse spacing scale (10→10, 8→8) | theme.css:1064 |
| `padding` | `0 10px 0 36px` | Reuse spacing scale (10→10, 36→32) | theme.css:679 |
| `padding` | `0 10px 12px` | Reuse spacing scale (10→10, 12→12) | theme.css:851 |
| `padding` | `0 12px` | Reuse spacing scale (12→12) | index.css:227; theme.css:472, 552, 635, 844 |
| `padding` | `0 12px 0 20px` | Reuse spacing scale (12→12, 20→20) | theme.css:463, 1171 |
| `padding` | `0 14px` | Reuse spacing scale (14→12) | index.css:243; theme.css:753, 776 |
| `padding` | `0 16px` | Reuse spacing scale (16→16) | theme.css:419, 843 |
| `padding` | `0 18px` | Reuse spacing scale (18→16) | index.css:61, 422 |
| `padding` | `0 20px` | Reuse spacing scale (20→20) | theme.css:780 |
| `padding` | `0 20px 0 16px` | Reuse spacing scale (20→20, 16→16) | index.css:241 |
| `padding` | `0 24px` | Reuse spacing scale (24→24) | index.css:432; theme.css:587, 648, 745 |
| `padding` | `0 28px` | Reuse spacing scale (28→24) | index.css:68 |
| `padding` | `1em` | Keep local geometry, data or state; reuse tokens for style within it | code.css:2 |
| `padding` | `1px 4px` | Reuse spacing scale (1→4, 4→4) | theme.css:486, 513 |
| `padding` | `1px 6px` | Reuse spacing scale (1→4, 6→6) | index.css:199, 408; theme.css:810, 1058 |
| `padding` | `1px 8px` | Reuse spacing scale (1→4, 8→8) | theme.css:1050 |
| `padding` | `2px` | Reuse spacing scale (2→4) | theme.css:694, 1102 |
| `padding` | `2px 2px 0` | Reuse spacing scale (2→4) | index.css:245 |
| `padding` | `2px 4px` | Reuse spacing scale (2→4, 4→4) | theme.css:492, 496 |
| `padding` | `2px 6px` | Reuse spacing scale (2→4, 6→6) | index.css:387 |
| `padding` | `2px 8px` | Reuse spacing scale (2→4, 8→8) | theme.css:1062 |
| `padding` | `2px 8px 10px` | Reuse spacing scale (2→4, 8→8, 10→10) | theme.css:798 |
| `padding` | `2px 10px` | Reuse spacing scale (2→4, 10→10) | index.css:126; theme.css:693, 1056, 1152 |
| `padding` | `3px 0` | Reuse spacing scale (3→4) | theme.css:1089 |
| `padding` | `3px 5px` | Reuse spacing scale (3→4, 5→4) | code.css:3; index.css:379 |
| `padding` | `3px 6px` | Reuse spacing scale (3→4, 6→6) | index.css:95 |
| `padding` | `3px 14px` | Reuse spacing scale (3→4, 14→12) | theme.css:855 |
| `padding` | `4px` | Reuse spacing scale (4→4) | theme.css:1161 |
| `padding` | `4px 6px` | Reuse spacing scale (4→4, 6→6) | theme.css:822, 1167 |
| `padding` | `4px 6px 4px 4px` | Reuse spacing scale (4→4, 6→6) | theme.css:1158 |
| `padding` | `4px 8px` | Reuse spacing scale (4→4, 8→8) | theme.css:490, 529, 1139 |
| `padding` | `4px 8px 8px` | Reuse spacing scale (4→4, 8→8) | theme.css:547 |
| `padding` | `4px 10px` | Reuse spacing scale (4→4, 10→10) | theme.css:1187 |
| `padding` | `4px 16px 4px 8px` | Reuse spacing scale (4→4, 16→16, 8→8) | theme.css:1078 |
| `padding` | `4px 20px` | Reuse spacing scale (4→4, 20→20) | index.css:352; theme.css:662 |
| `padding` | `4px 20px 20px` | Reuse spacing scale (4→4, 20→20) | index.css:122 |
| `padding` | `4px 24px 24px` | Reuse spacing scale (4→4, 24→24) | index.css:289 |
| `padding` | `5px 8px` | Reuse spacing scale (5→4, 8→8) | theme.css:518 |
| `padding` | `5px 10px` | Reuse spacing scale (5→4, 10→10) | theme.css:1013 |
| `padding` | `5px 12px` | Reuse spacing scale (5→4, 12→12) | theme.css:667 |
| `padding` | `6px` | Reuse spacing scale (6→6) | theme.css:429, 539, 1087 |
| `padding` | `6px 0` | Reuse spacing scale (6→6) | index.css:451; theme.css:943, 1077 |
| `padding` | `6px 0 4px` | Reuse spacing scale (6→6, 4→4) | theme.css:399 |
| `padding` | `6px 4px 0` | Reuse spacing scale (6→6, 4→4) | theme.css:991 |
| `padding` | `6px 8px` | Reuse spacing scale (6→6, 8→8) | theme.css:405, 899, 935, 962 |
| `padding` | `6px 10px` | Reuse spacing scale (6→6, 10→10) | theme.css:380, 501, 879, 941 |
| `padding` | `6px 12px 6px 8px` | Reuse spacing scale (6→6, 12→12, 8→8) | index.css:329 |
| `padding` | `6px var(--task-gutter)` | Reuse spacing scale (6→6) | theme.css:775 |
| `padding` | `8px` | Reuse spacing scale (8→8) | theme.css:432, 502, 517, 530, 691 |
| `padding` | `8px 0` | Reuse spacing scale (8→8) | theme.css:649 |
| `padding` | `8px 6px 6px` | Reuse spacing scale (8→8, 6→6) | theme.css:597 |
| `padding` | `8px 6px 9px` | Reuse spacing scale (8→8, 6→6, 9→8) | theme.css:845 |
| `padding` | `8px 8px` | Reuse spacing scale (8→8) | theme.css:987 |
| `padding` | `8px 10px` | Reuse spacing scale (8→8, 10→10) | index.css:261, 341, 406; theme.css:540, 626, 939, 950, 1131 |
| `padding` | `8px 12px` | Reuse spacing scale (8→8, 12→12) | theme.css:485, 511, 826, 938 |
| `padding` | `8px 14px` | Reuse spacing scale (8→8, 14→12) | theme.css:1094 |
| `padding` | `8px 16px` | Reuse spacing scale (8→8, 16→16) | theme.css:849 |
| `padding` | `8px var(--task-gutter) 32px` | Reuse spacing scale (8→8, 32→32) | theme.css:783, 813 |
| `padding` | `9px 8px` | Reuse spacing scale (9→8, 8→8) | theme.css:975 |
| `padding` | `9px 16px` | Reuse spacing scale (9→8, 16→16) | index.css:140 |
| `padding` | `10px 0 6px` | Reuse spacing scale (10→10, 6→6) | theme.css:852 |
| `padding` | `10px 8px 10px 12px` | Reuse spacing scale (10→10, 8→8, 12→12) | index.css:386 |
| `padding` | `10px 10px 6px 10px` | Reuse spacing scale (10→10, 6→6) | theme.css:797 |
| `padding` | `10px 12px` | Reuse spacing scale (10→10, 12→12) | index.css:119, 156, 177, 314, 393, 439; theme.css:607, 617, 689, 723, 735, 799, 828, 856, 1211 |
| `padding` | `10px 12px 10px 16px` | Reuse spacing scale (10→10, 12→12, 16→16) | theme.css:1178 |
| `padding` | `10px 12px 10px 20px` | Reuse spacing scale (10→10, 12→12, 20→20) | index.css:375 |
| `padding` | `10px 14px` | Reuse spacing scale (10→10, 14→12) | theme.css:686, 958, 995, 1004, 1043, 1072 |
| `padding` | `10px 20px` | Reuse spacing scale (10→10, 20→20) | theme.css:1150 |
| `padding` | `12px` | Reuse spacing scale (12→12) | index.css:313; theme.css:789 |
| `padding` | `12px 0` | Reuse spacing scale (12→12) | index.css:365 |
| `padding` | `12px 0 16px` | Reuse spacing scale (12→12, 16→16) | index.css:83 |
| `padding` | `12px 8px` | Reuse spacing scale (12→12, 8→8) | theme.css:598 |
| `padding` | `12px 12px 6px` | Reuse spacing scale (12→12, 6→6) | index.css:440 |
| `padding` | `12px 14px` | Reuse spacing scale (12→12, 14→12) | index.css:345; theme.css:506 |
| `padding` | `12px 16px` | Reuse spacing scale (12→12, 16→16) | index.css:347; theme.css:1208 |
| `padding` | `12px 20px` | Reuse spacing scale (12→12, 20→20) | theme.css:477 |
| `padding` | `12px 24px 16px` | Reuse spacing scale (12→12, 24→24, 16→16) | index.css:137; theme.css:747 |
| `padding` | `13px 0` | Reuse spacing scale (13→12) | theme.css:645 |
| `padding` | `14px` | Reuse spacing scale (14→12) | index.css:174, 220 |
| `padding` | `14px 0` | Reuse spacing scale (14→12) | theme.css:806 |
| `padding` | `14px 0 20px` | Reuse spacing scale (14→12, 20→20) | index.css:431 |
| `padding` | `14px 8px 6px` | Reuse spacing scale (14→12, 8→8, 6→6) | theme.css:819 |
| `padding` | `14px 12px` | Reuse spacing scale (14→12, 12→12) | index.css:442 |
| `padding` | `14px 14px` | Reuse spacing scale (14→12) | theme.css:505 |
| `padding` | `14px 16px` | Reuse spacing scale (14→12, 16→16) | index.css:186; theme.css:1044 |
| `padding` | `14px 16px 12px` | Reuse spacing scale (14→12, 16→16, 12→12) | theme.css:965 |
| `padding` | `14px 24px` | Reuse spacing scale (14→12, 24→24) | theme.css:562 |
| `padding` | `16px` | Reuse spacing scale (16→16) | index.css:117, 234; theme.css:1184 |
| `padding` | `16px 0 0` | Reuse spacing scale (16→16) | index.css:69 |
| `padding` | `16px 12px` | Reuse spacing scale (16→16, 12→12) | theme.css:581 |
| `padding` | `16px 12px 14px` | Reuse spacing scale (16→16, 12→12, 14→12) | index.css:248 |
| `padding` | `16px 16px 0` | Reuse spacing scale (16→16) | index.css:145 |
| `padding` | `16px 16px 40px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:457 |
| `padding` | `16px 20px` | Reuse spacing scale (16→16, 20→20) | index.css:118 |
| `padding` | `20px` | Reuse spacing scale (20→20) | theme.css:1047 |
| `padding` | `20px 24px` | Reuse spacing scale (20→20, 24→24) | index.css:285, 307, 426; theme.css:560 |
| `padding` | `20px 24px 0` | Reuse spacing scale (20→20, 24→24) | index.css:57, 430 |
| `padding` | `20px 24px 24px` | Reuse spacing scale (20→20, 24→24) | theme.css:558 |
| `padding` | `20px 28px` | Reuse spacing scale (20→20, 28→24) | theme.css:1183 |
| `padding` | `20px 32px 48px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:414 |
| `padding` | `24px` | Reuse spacing scale (24→24) | index.css:94; theme.css:1180 |
| `padding` | `24px 0` | Reuse spacing scale (24→24) | index.css:71; theme.css:589 |
| `padding` | `24px 16px` | Reuse spacing scale (24→24, 16→16) | index.css:268 |
| `padding` | `24px 32px 40px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:233 |
| `padding` | `24px var(--task-gutter) 0` | Reuse spacing scale (24→24) | theme.css:772 |
| `padding` | `28px 16px` | Reuse spacing scale (28→24, 16→16) | theme.css:741 |
| `padding` | `28px 20px` | Reuse spacing scale (28→24, 20→20) | index.css:391 |
| `padding` | `40px 32px 64px` | Keep footprint as local layout; reuse spacing tokens for small insets | index.css:267 |
| `padding` | `56px 8px 16px` | Keep footprint as local layout; reuse spacing tokens for small insets | theme.css:1189 |
| `padding` | `56px 72px 24px` | Keep footprint as local layout; reuse spacing tokens for small insets | theme.css:1169 |
| `right` | `-3px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:256, 322; theme.css:919 |
| `right` | `-6px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:711, 833 |
| `right` | `-14px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:336 |
| `right` | `2px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:522 |
| `right` | `6px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:128, 257; theme.css:1122 |
| `right` | `8px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:867, 976 |
| `right` | `10px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:99 |
| `right` | `12px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1175 |
| `right` | `14px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1116 |
| `right` | `16px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1101 |
| `row-gap` | `16px` | Reuse spacing scale (16→16) | index.css:459 |
| `scale` | `.8` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:373 |
| `scale` | `.96` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:362 |
| `scale` | `.98` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:363, 364 |
| `scrollbar-color` | `rgb(var(--frame) / .28) transparent` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1219 |
| `scrollbar-color` | `rgb(var(--scroll) / .25) transparent` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1218 |
| `text-shadow` | `0 0 4px var(--portrait-glow), 0 0 2px var(--portrait-glow)` | Reuse existing elevation or merge a shared state treatment | index.css:100 |
| `top` | `-4px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:833 |
| `top` | `-6px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:711 |
| `top` | `-10px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:336 |
| `top` | `-12px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1101 |
| `top` | `-16px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1102 |
| `top` | `2px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:522 |
| `top` | `6px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:128, 257; theme.css:1122 |
| `top` | `12px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:99 |
| `top` | `20px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:77, 139, 425 |
| `top` | `24px` | Keep local geometry, data or state; reuse tokens for style within it | index.css:288 |
| `top` | `34px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:685 |
| `top` | `50%` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:677, 912, 1116, 1174 |
| `top` | `54px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:953 |
| `transform` | `rotate(90deg)` | Reuse motion tokens; keep local keyframe geometry | theme.css:338 |
| `transform` | `rotate(360deg)` | Reuse motion tokens; keep local keyframe geometry | index.css:130 |
| `transform` | `translateX(-50%)` | Reuse motion tokens; keep local keyframe geometry | theme.css:685, 953 |
| `transform` | `translateY(-1px)` | Reuse motion tokens; keep local keyframe geometry | theme.css:315 |
| `transform` | `translateY(-3px)` | Reuse motion tokens; keep local keyframe geometry | theme.css:672 |
| `transform` | `translateY(-50%)` | Reuse motion tokens; keep local keyframe geometry | theme.css:677, 912, 1174 |
| `translate` | `0 -4px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:364 |
| `translate` | `0 -50%` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:1116 |
| `translate` | `0 4px` | Keep local geometry, data or state; reuse tokens for style within it | theme.css:363 |
| `width` | `1px` | Merge with repeated control, avatar, icon or spacing size | theme.css:546 |
| `width` | `6px` | Merge with repeated control, avatar, icon or spacing size | theme.css:670, 923 |
| `width` | `8px` | Merge with repeated control, avatar, icon or spacing size | theme.css:467, 584, 866, 937, 1199 |
| `width` | `10px` | Merge with repeated control, avatar, icon or spacing size | theme.css:807 |
| `width` | `12px` | Merge with repeated control, avatar, icon or spacing size | index.css:256, 322 |
| `width` | `14px` | Merge into role-matched size; compare before and after | index.css:410; theme.css:545 |
| `width` | `16px` | Merge with repeated control, avatar, icon or spacing size | theme.css:727, 1083, 1215 |
| `width` | `18px` | Merge into role-matched size; compare before and after | theme.css:522, 1020, 1085 |
| `width` | `20px` | Merge with repeated control, avatar, icon or spacing size | index.css:128, 213, 348; theme.css:413 |
| `width` | `22px` | Merge into role-matched size; compare before and after | index.css:409; theme.css:711, 1116 |
| `width` | `24px` | Merge with repeated control, avatar, icon or spacing size | index.css:129, 388, 402; theme.css:475, 606, 868, 1122, 1124 |
| `width` | `26px` | Merge into role-matched size; compare before and after | index.css:96, 257, 367; theme.css:972 |
| `width` | `28px` | Merge with repeated control, avatar, icon or spacing size | index.css:394; theme.css:412, 424, 548, 550, 664, 981, 1095 |
| `width` | `30px` | Merge into role-matched size; compare before and after | index.css:161; theme.css:549 |
| `width` | `32px` | Merge with repeated control, avatar, icon or spacing size | theme.css:531, 817 |
| `width` | `34px` | Merge into role-matched size; compare before and after | theme.css:914 |
| `width` | `36px` | Merge with repeated control, avatar, icon or spacing size | index.css:320; theme.css:410, 416, 445, 742, 1163, 1172 |
| `width` | `40%` | Keep local layout constraint; use shared size where the same role repeats | theme.css:604 |
| `width` | `40px` | Merge with repeated control, avatar, icon or spacing size | index.css:101, 160 |
| `width` | `42px` | Merge into role-matched size; compare before and after | theme.css:402 |
| `width` | `44px` | Merge with repeated control, avatar, icon or spacing size | index.css:252; theme.css:482, 1112 |
| `width` | `48px` | Merge with repeated control, avatar, icon or spacing size | theme.css:1174 |
| `width` | `52px` | Keep local layout constraint; use shared size where the same role repeats | index.css:210 |
| `width` | `58px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:399 |
| `width` | `64px` | Keep local layout constraint; use shared size where the same role repeats | index.css:100, 162; theme.css:520 |
| `width` | `65%` | Keep local layout constraint; use shared size where the same role repeats | theme.css:605 |
| `width` | `88px` | Keep local layout constraint; use shared size where the same role repeats | index.css:163, 191 |
| `width` | `100%` | Keep local layout constraint; use shared size where the same role repeats | index.css:92, 110, 120, 124, 140, 248, 292, 313, 329, 341, 406, 442; theme.css:405, 501, 505, 521, 540, 562, 626, 679, 686, 822, 828, 899, 941, 975, 1078, 1109, 1182, 1189 |
| `width` | `128px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:706 |
| `width` | `160px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:526 |
| `width` | `184px` | Keep local layout constraint; use shared size where the same role repeats | index.css:139 |
| `width` | `220px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:430 |
| `width` | `240px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:527, 879 |
| `width` | `280px` | Keep local layout constraint; use shared size where the same role repeats | index.css:181; theme.css:1158 |
| `width` | `290px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:539 |
| `width` | `340px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:429, 517 |
| `width` | `400px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:821 |
| `width` | `440px` | Keep local layout constraint; use shared size where the same role repeats | index.css:136 |
| `width` | `560px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:676, 685 |
| `width` | `960px` | Keep local layout constraint; use shared size where the same role repeats | theme.css:579 |
| `width` | `calc(100% - 16px)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:463, 470 |
| `width` | `min(720px, calc(100vw - 32px))` | Keep local layout constraint; use shared size where the same role repeats | theme.css:953 |
| `width` | `min(820px, 100vw)` | Keep local layout constraint; use shared size where the same role repeats | theme.css:1177 |
| `z-index` | `-1` | Keep stack order; consolidate overlay layers by role | theme.css:339, 343 |
| `z-index` | `1` | Keep stack order; consolidate overlay layers by role | index.css:99, 117; theme.css:816, 852 |
| `z-index` | `2` | Keep stack order; consolidate overlay layers by role | index.css:67, 83, 137; theme.css:1101 |
| `z-index` | `5` | Keep stack order; consolidate overlay layers by role | index.css:135 |
| `z-index` | `20` | Keep stack order; consolidate overlay layers by role | theme.css:685, 923 |
| `z-index` | `25` | Keep stack order; consolidate overlay layers by role | theme.css:517, 530, 539 |
| `z-index` | `28` | Keep stack order; consolidate overlay layers by role | theme.css:953 |
| `z-index` | `30` | Keep stack order; consolidate overlay layers by role | index.css:46 |
| `z-index` | `40` | Keep stack order; consolidate overlay layers by role | index.css:47; theme.css:429, 879, 1176 |
| `z-index` | `50` | Keep stack order; consolidate overlay layers by role | theme.css:1169 |
| `z-index` | `60` | Keep stack order; consolidate overlay layers by role | theme.css:1077 |
| `z-index` | `70` | Keep stack order; consolidate overlay layers by role | theme.css:1094 |
| `z-index` | `80` | Keep stack order; consolidate overlay layers by role | theme.css:380 |

## Tailwind sizes and spacing in JSX

Keep local geometry and state positioning. Reuse size tokens for repeated control sizes and migrate visual gaps/insets to the spacing scale; responsive and arbitrary layout constraints remain local when their role is unique.

| Class | Decision | Baseline locations |
| --- | --- | --- |
| `-mt-0.5` | Reuse spacing scale (2→4) | ArchivedModal.tsx:40; MessagePane.tsx:128, 143; TaskDetail.tsx:189 |
| `align-[1px]` | Reuse spacing scale (1→4) | QuestionCard.tsx:135 |
| `bg-[rgb(var(--frame)/.2)]` | Reuse corresponding utility or keep layout geometry | Sidebar.tsx:204, 222 |
| `flex-[1_1_180px]` | Reuse corresponding utility or keep layout geometry | AgentForm.tsx:345 |
| `gap-1` | Reuse spacing scale (4→4) | AgentsPage.tsx:93; MembersModal.tsx:85, 86; MessagePane.tsx:145, 147, 153; Rail.tsx:36; SkillsField.tsx:47; TeamModal.tsx:94 |
| `gap-1.5` | Reuse spacing scale (6→6) | AgentsPage.tsx:61, 104; ChangesPanel.tsx:155; CodexSetupModal.tsx:74; FileCards.tsx:43; NewAgentPage.tsx:163; Sidebar.tsx:63; TaskBoard.tsx:119, 125 |
| `gap-2` | Reuse spacing scale (8→8) | AccountSettingsModal.tsx:93, 97, 110, 145; ActivityPage.tsx:106, 107, 151; AddWorkspaceModal.tsx:41; AgentForm.tsx:393, 408, 450; AgentPage.tsx:47, 213, 310; AgentsPage.tsx:98, 170, 202, 230; ApprovalCard.tsx:33; ChangesPanel.tsx:49, 121, 123, 153, 175, 187, 227, 228; Composer.tsx:208; DetailsModal.tsx:114, 125; EditAgentPage.tsx:101; FolderField.tsx:52; FolderPicker.tsx:27; HomePage.tsx:79; LimitsForm.tsx:125, 155; MembersModal.tsx:104; MemoryEditor.tsx:136, 168, 174; MentionPopover.tsx:14; MessagePane.tsx:108, 135, 240; MessageRow.tsx:55; NewAgentPage.tsx:158, 305; NewChannelModal.tsx:123, 155; PortraitPanel.tsx:134, 144; Skeleton.tsx:59, 80; SummaryPanel.tsx:104; TaskBoard.tsx:98; TaskDetail.tsx:96, 133, 150, 166, 182, 187; TaskList.tsx:35, 42, 66; TeamModal.tsx:90, 110; TopBar.tsx:74, 85; WorkspaceSettingsModal.tsx:95, 148, 162, 187 |
| `gap-2.5` | Reuse spacing scale (10→10) | Rail.tsx:110 |
| `gap-3` | Reuse spacing scale (12→12) | AccountSettingsModal.tsx:172; AdminModal.tsx:73; AgentsPage.tsx:194, 222; ChangesPanel.tsx:124; CodexSetupModal.tsx:72; DetailsModal.tsx:71; DiscardChangesModal.tsx:12; HomePage.tsx:122; MessagePane.tsx:119, 238, 244; Skeleton.tsx:87; TeamModal.tsx:57; dialog.tsx:88 |
| `gap-4` | Reuse spacing scale (16→16) | AgentPage.tsx:207; HomePage.tsx:58; NewAgentPage.tsx:289; WorkspaceSettingsModal.tsx:92 |
| `gap-5` | Reuse spacing scale (20→20) | AgentPage.tsx:32, 44, 226; SummaryPanel.tsx:29; Viewer.tsx:167 |
| `gap-6` | Reuse spacing scale (24→24) | AccountSettingsModal.tsx:87; AgentPage.tsx:46 |
| `gap-x-6` | Reuse spacing scale (24→24) | AgentForm.tsx:344, 429 |
| `gap-y-3` | Reuse spacing scale (12→12) | AgentForm.tsx:429 |
| `gap-y-4` | Reuse spacing scale (16→16) | AgentForm.tsx:344 |
| `grid-cols-[72px_minmax(0,1fr)]` | Reuse corresponding utility or keep layout geometry | App.tsx:93 |
| `grid-rows-[46px_1fr]` | Reuse corresponding utility or keep layout geometry | App.tsx:93 |
| `grid-rows-[minmax(0,1fr)]` | Reuse corresponding utility or keep layout geometry | App.tsx:139 |
| `h-[49px]` | Keep local footprint or merge into shared size variant | TaskDetail.tsx:96 |
| `h-[min(90vh,820px)]` | Keep local footprint or merge into shared size variant | NewChannelModal.tsx:70 |
| `h-[min(90vh,860px)]` | Keep local footprint or merge into shared size variant | DetailsModal.tsx:68 |
| `h-5` | Keep local footprint or merge into shared size variant | Sidebar.tsx:204, 222 |
| `h-20` | Keep local footprint or merge into shared size variant | MessagePane.tsx:238 |
| `left-5` | Keep positioning; reuse spacing token for visual insets | MentionPopover.tsx:8 |
| `m-0` | Reuse corresponding utility or keep layout geometry | AgentsPage.tsx:97 |
| `max-h-[80vh]` | Keep local footprint or merge into shared size variant | AdminModal.tsx:41; ArchivedModal.tsx:21; CleanupCard.tsx:54; MembersModal.tsx:56 |
| `max-w-[240px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:345 |
| `max-w-[280px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:51 |
| `max-w-[320px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:364 |
| `max-w-[360px]` | Keep local footprint or merge into shared size variant | NewAgentPage.tsx:135 |
| `max-w-[640px]` | Keep local footprint or merge into shared size variant | AccountSettingsModal.tsx:145 |
| `mb-0.5` | Reuse spacing scale (2→4) | MessageRow.tsx:208 |
| `mb-1` | Reuse spacing scale (4→4) | AgentPage.tsx:210; ChangesPanel.tsx:184, 199; HomePage.tsx:79; MentionPopover.tsx:8; TaskDetail.tsx:157; TeamModal.tsx:98 |
| `mb-2` | Reuse spacing scale (8→8) | AgentPage.tsx:249; NewAgentPage.tsx:268 |
| `mb-3` | Reuse spacing scale (12→12) | ActivityPage.tsx:176; PortraitPanel.tsx:133, 134; SummaryPanel.tsx:53, 94 |
| `mb-4` | Reuse spacing scale (16→16) | ActivityPage.tsx:178; AgentsPage.tsx:170; ArchivedModal.tsx:24; CleanupCard.tsx:57; HomePage.tsx:49; NewChannelModal.tsx:112 |
| `mb-5` | Reuse spacing scale (20→20) | AgentPage.tsx:43 |
| `min-h-0` | Keep local footprint or merge into shared size variant | App.tsx:139; ActivityPage.tsx:170; AdminModal.tsx:43; DetailsModal.tsx:70, 89; HomePage.tsx:31; MemoryEditor.tsx:168; MessagePane.tsx:105, 237; NewChannelModal.tsx:72, 73; Sidebar.tsx:184; Skeleton.tsx:69; TaskPage.tsx:34, 35, 53, 61; Viewer.tsx:124 |
| `min-w-0` | Keep local footprint or merge into shared size variant | App.tsx:139; AccountSettingsModal.tsx:91; ActivityPage.tsx:106, 150; AdminModal.tsx:54; AgentForm.tsx:296; AgentPage.tsx:173, 199, 284; AgentsPage.tsx:196, 224; ArchivedModal.tsx:29, 39; ChangesPanel.tsx:154, 187, 189, 208; CleanupCard.tsx:64; DetailsModal.tsx:70, 115; EditAgentPage.tsx:70; FileCards.tsx:63; HomePage.tsx:31, 99, 221, 310, 383, 403, 471; LaptopBanners.tsx:34, 56, 83; MembersModal.tsx:80, 94, 103; MemoryEditor.tsx:150, 168; MessagePane.tsx:105, 107, 112, 119, 216, 237; MessageRow.tsx:57; NewAgentPage.tsx:80, 158; NewChannelModal.tsx:122, 136, 157, 158; NotificationBanner.tsx:12; QuestionCard.tsx:113; SettingsModal.tsx:43; Sidebar.tsx:184; Skeleton.tsx:29, 58; SkillsField.tsx:60; SummaryPanel.tsx:91; SwitchNotice.tsx:43; TaskBoard.tsx:119, 125, 126; TaskDetail.tsx:131, 133, 134; TaskList.tsx:35, 38, 42; TaskPage.tsx:34, 35, 53; TeamModal.tsx:59; TipCard.tsx:20; Viewer.tsx:54, 101; WorkspaceSettingsModal.tsx:120, 129, 135, 148, 163, 186, 187, 206; WorkspaceSwitcher.tsx:85, 179, 226 |
| `ml-1.5` | Reuse spacing scale (6→6) | AgentsPage.tsx:131 |
| `ml-2` | Reuse spacing scale (8→8) | EditAgentPage.tsx:65; QuestionCard.tsx:135; SkillsField.tsx:61 |
| `mr-1` | Reuse spacing scale (4→4) | ArchivedModal.tsx:40; MessagePane.tsx:113, 117, 128, 143; TaskDetail.tsx:189 |
| `mr-2` | Reuse spacing scale (8→8) | MessagePane.tsx:125, 127, 131 |
| `mt-0.5` | Reuse spacing scale (2→4) | AgentForm.tsx:394, 409 |
| `mt-1` | Reuse spacing scale (4→4) | AccountSettingsModal.tsx:146, 150; ActivityPage.tsx:128, 178; AddWorkspaceModal.tsx:38; AgentForm.tsx:51, 260, 262, 278, 317, 332, 336, 347, 356, 366, 387, 402, 405, 434; AgentsPage.tsx:96; ChangesPanel.tsx:158, 171; FolderField.tsx:38, 47; MessagePane.tsx:124; TaskDetail.tsx:124; TeamModal.tsx:94, 100; WorkspaceSettingsModal.tsx:191, 192 |
| `mt-2` | Reuse spacing scale (8→8) | AgentForm.tsx:352, 371; AgentPage.tsx:37; ChangesPanel.tsx:111, 138, 216; HomePage.tsx:47, 128, 482; MessageRow.tsx:61; SummaryPanel.tsx:103; SwitchNotice.tsx:42; TaskBoard.tsx:97, 119, 125; TaskDetail.tsx:166; TaskPage.tsx:26; TopBar.tsx:75 |
| `mt-3` | Reuse spacing scale (12→12) | AdminModal.tsx:71; AgentPage.tsx:219; AgentsPage.tsx:76; ChangesPanel.tsx:120; LimitsForm.tsx:98, 153; MessagePane.tsx:164; Skeleton.tsx:91; SummaryPanel.tsx:104; TaskBoard.tsx:98; WorkspaceSettingsModal.tsx:134; dialog.tsx:85 |
| `mt-4` | Reuse spacing scale (16→16) | AccountSettingsModal.tsx:97; ChangesPanel.tsx:121; HomePage.tsx:50; LimitsForm.tsx:155; NewAgentPage.tsx:171; TaskPage.tsx:27 |
| `mt-5` | Reuse spacing scale (20→20) | AccountSettingsModal.tsx:110 |
| `mt-6` | Reuse spacing scale (24→24) | AgentsPage.tsx:215 |
| `mt-8` | Reuse spacing scale (32→32) | AgentsPage.tsx:168 |
| `my-1` | Reuse spacing scale (4→4) | Rail.tsx:114 |
| `p-3` | Reuse spacing scale (12→12) | MessagePane.tsx:244 |
| `p-4` | Reuse spacing scale (16→16) | TaskDetail.tsx:100; Viewer.tsx:121 |
| `p-6` | Reuse spacing scale (24→24) | ArchivedModal.tsx:23; CleanupCard.tsx:56 |
| `p-7` | Reuse spacing scale (28→24) | MembersModal.tsx:58 |
| `p-8` | Reuse spacing scale (32→32) | MessagePane.tsx:27 |
| `pb-1` | Reuse spacing scale (4→4) | AddWorkspaceModal.tsx:31; Composer.tsx:193 |
| `pb-2` | Reuse spacing scale (8→8) | AdminModal.tsx:42; CodexSetupModal.tsx:34; Composer.tsx:208; DetailsModal.tsx:71; DiscardChangesModal.tsx:10; Skeleton.tsx:69; dialog.tsx:81 |
| `pb-2.5` | Reuse spacing scale (10→10) | ToolCallRow.tsx:28 |
| `pb-3` | Reuse spacing scale (12→12) | AgentForm.tsx:67; NewAgentPage.tsx:134, 256, 267; TeamModal.tsx:57, 65 |
| `pb-4` | Reuse spacing scale (16→16) | ArchivedModal.tsx:22; CleanupCard.tsx:55; DetailsModal.tsx:124 |
| `pb-5` | Reuse spacing scale (20→20) | AddWorkspaceModal.tsx:32; ChangesPanel.tsx:46; DetailsModal.tsx:125; MembersModal.tsx:57; NewAgentPage.tsx:303; NewChannelModal.tsx:71; TeamModal.tsx:108 |
| `pb-6` | Reuse spacing scale (24→24) | NewAgentPage.tsx:140; dialog.tsx:82 |
| `pb-7` | Reuse spacing scale (28→24) | AdminModal.tsx:73; CodexSetupModal.tsx:72; DiscardChangesModal.tsx:12; MessagePane.tsx:158, 243 |
| `pl-1` | Reuse spacing scale (4→4) | MessageRow.tsx:105 |
| `pl-3` | Reuse spacing scale (12→12) | menu.tsx:159 |
| `pl-4` | Reuse spacing scale (16→16) | ToolCallRow.tsx:52 |
| `pt-[9px]` | Reuse spacing scale (9→8) | TaskDetail.tsx:131 |
| `pt-0.5` | Reuse spacing scale (2→4) | ChangesPanel.tsx:188 |
| `pt-1` | Reuse spacing scale (4→4) | ApprovalCard.tsx:33; NewAgentPage.tsx:163 |
| `pt-2` | Reuse spacing scale (8→8) | AgentsPage.tsx:202, 230; HomePage.tsx:322; Rail.tsx:36; TaskDetail.tsx:187 |
| `pt-3` | Reuse spacing scale (12→12) | NewAgentPage.tsx:303; TeamModal.tsx:108 |
| `pt-5` | Reuse spacing scale (20→20) | AddWorkspaceModal.tsx:31; AgentForm.tsx:67; DetailsModal.tsx:124; MessagePane.tsx:158, 243; TeamModal.tsx:57 |
| `pt-6` | Reuse spacing scale (24→24) | AdminModal.tsx:73; ArchivedModal.tsx:22; CleanupCard.tsx:55; CodexSetupModal.tsx:72; DetailsModal.tsx:71; NewChannelModal.tsx:71; dialog.tsx:81, 88 |
| `pt-7` | Reuse spacing scale (28→24) | AdminModal.tsx:42; CodexSetupModal.tsx:34; DiscardChangesModal.tsx:10; MembersModal.tsx:57 |
| `pt-8` | Reuse spacing scale (32→32) | DiscardChangesModal.tsx:12 |
| `px-2` | Reuse spacing scale (8→8) | Rail.tsx:110 |
| `px-2.5` | Reuse spacing scale (10→10) | TeamModal.tsx:68; ToolCallRow.tsx:28 |
| `px-3` | Reuse spacing scale (12→12) | ChangesPanel.tsx:124, 211; Composer.tsx:208; MentionPopover.tsx:9, 14; Sidebar.tsx:243 |
| `px-4` | Reuse spacing scale (16→16) | ActivityPage.tsx:77; TaskDetail.tsx:96; TopBar.tsx:80 |
| `px-5` | Reuse spacing scale (20→20) | AddWorkspaceModal.tsx:31, 32; AgentForm.tsx:67; ChangesPanel.tsx:46; Composer.tsx:193; DetailsModal.tsx:124, 125; MessagePane.tsx:106, 162, 238; PortraitPanel.tsx:132; TaskPage.tsx:51 |
| `px-6` | Reuse spacing scale (24→24) | ActivityPage.tsx:172; ArchivedModal.tsx:22; CleanupCard.tsx:55; DetailsModal.tsx:71, 114; NewChannelModal.tsx:71, 155; SettingsModal.tsx:38; TeamModal.tsx:57, 65, 108; dialog.tsx:81, 82 |
| `px-7` | Reuse spacing scale (28→24) | AdminModal.tsx:42, 43, 73; CodexSetupModal.tsx:34, 35, 72; DiscardChangesModal.tsx:10, 11, 12; MembersModal.tsx:57 |
| `py-1` | Reuse spacing scale (4→4) | HomePage.tsx:58; MentionPopover.tsx:9 |
| `py-1.5` | Reuse spacing scale (6→6) | MentionPopover.tsx:14; Rail.tsx:110 |
| `py-2` | Reuse spacing scale (8→8) | ChangesPanel.tsx:124, 211; MessagePane.tsx:190, 194; NewAgentPage.tsx:152, 295; Sidebar.tsx:189; TaskPage.tsx:51; TeamModal.tsx:68 |
| `py-3` | Reuse spacing scale (12→12) | TopBar.tsx:80 |
| `py-4` | Reuse spacing scale (16→16) | DetailsModal.tsx:114; NewChannelModal.tsx:155 |
| `py-5` | Reuse spacing scale (20→20) | SettingsModal.tsx:38 |
| `py-6` | Reuse spacing scale (24→24) | MessagePane.tsx:162 |
| `py-8` | Reuse spacing scale (32→32) | ActivityPage.tsx:77 |
| `right-5` | Keep positioning; reuse spacing token for visual insets | MentionPopover.tsx:8 |
| `size-40` | Keep local footprint or merge into shared size variant | AccountSettingsModal.tsx:89 |
| `space-y-1` | Reuse spacing scale (4→4) | AgentPage.tsx:211; ChangesPanel.tsx:185; MessageRow.tsx:100 |
| `space-y-1.5` | Reuse spacing scale (6→6) | ChangesPanel.tsx:200; UsagePanel.tsx:27 |
| `space-y-2` | Reuse spacing scale (8→8) | AgentPage.tsx:250; FolderField.tsx:28; FolderPicker.tsx:26; SkillsField.tsx:51; ToolCallRow.tsx:28; UsagePanel.tsx:21; WorkspaceSettingsModal.tsx:169 |
| `space-y-3` | Reuse spacing scale (12→12) | AgentForm.tsx:86; ArchivedModal.tsx:26; ChangesPanel.tsx:47; CleanupCard.tsx:59; NewAgentPage.tsx:256, 303; TeamModal.tsx:108 |
| `space-y-4` | Reuse spacing scale (16→16) | AddWorkspaceModal.tsx:32; ChangesPanel.tsx:46; NewChannelModal.tsx:118; TaskDetail.tsx:100; TeamModal.tsx:65 |
| `space-y-5` | Reuse spacing scale (20→20) | MembersModal.tsx:58 |
| `w-[160px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:433 |
| `w-[260px]` | Keep local footprint or merge into shared size variant | AgentsPage.tsx:174 |
| `w-[280px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:430 |
| `w-[480px]` | Keep local footprint or merge into shared size variant | ChangesPanel.tsx:44; dialog.tsx:80 |
| `w-[520px]` | Keep local footprint or merge into shared size variant | AdminModal.tsx:41; DiscardChangesModal.tsx:9 |
| `w-[560px]` | Keep local footprint or merge into shared size variant | ArchivedModal.tsx:21; CleanupCard.tsx:54; CodexSetupModal.tsx:33; TeamModal.tsx:56 |
| `w-[600px]` | Keep local footprint or merge into shared size variant | AddWorkspaceModal.tsx:30; MembersModal.tsx:56 |
| `w-[640px]` | Keep local footprint or merge into shared size variant | NewChannelModal.tsx:70; PortraitPanel.tsx:90, 130 |
| `w-[760px]` | Keep local footprint or merge into shared size variant | DetailsModal.tsx:68 |
| `w-[1120px]` | Keep local footprint or merge into shared size variant | AgentForm.tsx:65 |
| `w-3` | Keep local footprint or merge into shared size variant | Sidebar.tsx:23 |
| `w-5` | Keep local footprint or merge into shared size variant | Sidebar.tsx:204, 222, 229 |

## Inline styles

Runtime values are permitted where calculated from app state or user assets. Move static visual values into tokens, component variants or layout classes.

| Location | Style | Decision |
| --- | --- | --- |
| App.tsx:100 | `style={chat ? { gridTemplateColumns: ˋ${sbWidth}px minmax(0,1fr)ˋ } : undefined}` | Keep runtime value |
| App.tsx:102 | `style={{ left: sbWidth - 3 }}` | Keep runtime value |
| ActivityPage.tsx:148 | `style={{ width: 36, height: 36 }}` | Extract fixed part to a shared variant or layout class |
| AgentPage.tsx:35 | `style={{ '--cells': 4 } as React.CSSProperties}` | Extract fixed part to a shared variant or layout class |
| AgentPage.tsx:64 | `style={{ '--cells': cells.length } as React.CSSProperties}` | Keep runtime value |
| AgentPage.tsx:266 | `style={{ width: ˋ${maxConv ? Math.max(2, (measure(c) / maxConv) * 100) : 0}%ˋ }}` | Keep runtime value |
| Avatar.tsx:15 | `style={style}` | Keep runtime value |
| Avatar.tsx:17 | `style={{ ...style, background: tpl.color }}` | Keep runtime value |
| Avatar.tsx:19 | `style={{ ...style, background: tpl.color, color: 'var(--white)', fontWeight: 900, fontSize: Math.round(size * 0.5) }}` | Keep runtime dimension/color data; move fixed visual/state treatment to component |
| Avatar.tsx:57 | `style={{ width: box, height: box }}` | Keep runtime value |
| Avatar.tsx:71 | `style={{ width: size, height: size }}` | Keep runtime value |
| Avatar.tsx:76 | `style={style}` | Keep runtime value |
| Avatar.tsx:78 | `style={style}` | Keep runtime value |
| Avatar.tsx:86 | `style={{ ...style, backgroundImage: ˋurl("${portrait}")ˋ }}` | Keep runtime value |
| Avatar.tsx:88 | `style={style}` | Keep runtime value |
| Avatar.tsx:90 | `style={{ ...style, background: placeholderColor(agent.name.trim()), color: 'var(--white)', fontWeight: 900, fontSize: Math.round(size * 0.5) }}` | Keep runtime dimension/color data; move fixed visual/state treatment to component |
| Avatar.tsx:101 | `style={{ backgroundImage: ˋurl("${url}")ˋ }}` | Keep runtime value |
| DetailsModal.tsx:81 | `style={{ zIndex: 10 - i }}` | Keep runtime value |
| HomePage.tsx:84 | `style={{ transform: ˋtranslateX(${(done / steps.length) * 100 - 100}%)ˋ }}` | Keep runtime value |
| HomePage.tsx:316 | `style={{ width: ˋ${c.usd ? Math.max(2, (c.usd / max) * 100) : 0}%ˋ }}` | Keep runtime value |
| LiveIndicators.tsx:31 | `style={{ zIndex: 10 - i }}` | Keep runtime value |
| MentionPopover.tsx:17 | `style={{ width: 20, height: 20 }}` | Extract fixed part to a shared variant or layout class |
| MessagePane.tsx:106 | `style={{ height: 80 }}` | Extract fixed part to a shared variant or layout class |
| MessagePane.tsx:163 | `style={{ width: 64, height: 64, fontSize: 40 }}` | Extract fixed part to a shared variant or layout class |
| Modal.tsx:57 | `style={present ? undefined : { pointerEvents: 'none' }}` | Keep runtime value |
| NewAgentPage.tsx:334 | `style={{ backgroundImage: ˋurl("${avatarUrl}")ˋ }}` | Keep runtime value |
| Sidebar.tsx:37 | `style={{ overflow: 'hidden' }}` | Extract fixed part to a shared variant or layout class |
| Skeleton.tsx:14 | `style={{ width: px(w), height: px(h), flexShrink: 0, ...style }}` | Keep runtime value |
| Skeleton.tsx:29 | `style={{ gap }}` | Keep runtime value |
| Skeleton.tsx:44 | `style={{ gap: 7 }}` | Extract fixed part to a shared variant or layout class |
| Skeleton.tsx:58 | `style={{ gap: 8, paddingTop: 2 }}` | Extract fixed part to a shared variant or layout class |
| UsagePanel.tsx:34 | `style={{ width: ˋ${pct}%ˋ, background: pct >= 80 ? 'var(--yellow)' : 'var(--accent)' }}` | Keep runtime dimension/color data; move fixed visual/state treatment to component |
| WorkspaceAvatar.tsx:6 | `style={{ width: size, height: size }}` | Keep runtime value |
| WorkspaceAvatar.tsx:9 | `style={{ width: size, height: size, background: ws.color, fontSize: size * 0.55 }}` | Keep runtime dimension/color data; move fixed visual/state treatment to component |
| WorkspaceSwitcher.tsx:160 | `style={pos}` | Keep runtime value |
| menu.tsx:147 | `style={style}` | Keep runtime value |
| menu.tsx:175 | `style={{ x: '-50%' }}` | Extract fixed part to a shared variant or layout class |
| menu.tsx:294 | `style={rootStyle}` | Keep runtime value |
| menu.tsx:299 | `style={subPos ?? hidden}` | Keep runtime value |

## JSX size props

Shared primitives should own semantic icon, avatar and skeleton sizes. A precise size passed as local skeleton geometry, a responsive slot size, or a provider logo’s SVG coordinate is a layout or asset constant.

| Element and prop | Value | Decision | Baseline locations |
| --- | --- | --- | --- |
| `AgentAvatar.size` | `18` | Reuse size variant for the shared primitive | QuestionCard.tsx:172 |
| `AgentAvatar.size` | `20` | Reuse size variant for the shared primitive | MentionPopover.tsx:18 |
| `AgentAvatar.size` | `22` | Reuse size variant for the shared primitive | LimitsForm.tsx:125 |
| `AgentAvatar.size` | `24` | Reuse size variant for the shared primitive | Sidebar.tsx:174 |
| `AgentAvatar.size` | `26` | Reuse size variant for the shared primitive | TeamModal.tsx:74, 79 |
| `AgentAvatar.size` | `28` | Reuse size variant for the shared primitive | DetailsModal.tsx:81; LiveIndicators.tsx:31 |
| `AgentAvatar.size` | `32` | Reuse size variant for the shared primitive | AdminModal.tsx:53; MessagePane.tsx:120 |
| `AgentAvatar.size` | `36` | Reuse size variant for the shared primitive | ActivityPage.tsx:149; EditAgentPage.tsx:62; HomePage.tsx:220, 382 |
| `AgentAvatar.size` | `40` | Reuse size variant for the shared primitive | NewChannelModal.tsx:121, 135 |
| `AgentAvatar.size` | `44` | Reuse size variant for the shared primitive | AgentsPage.tsx:128; HomePage.tsx:123; MembersModal.tsx:79, 102 |
| `AgentAvatar.size` | `64` | Reuse size variant for the shared primitive | MessagePane.tsx:163 |
| `AgentAvatar.size` | `72` | Reuse size variant for the shared primitive | AgentPage.tsx:172 |
| `AgentAvatar.size` | `128` | Reuse size variant for the shared primitive | AgentForm.tsx:268 |
| `AvatarFace.size` | `14` | Reuse size variant for the shared primitive | TaskBits.tsx:21 |
| `AvatarFace.size` | `40` | Reuse size variant for the shared primitive | AccountSettingsModal.tsx:103 |
| `AvatarFace.size` | `44` | Reuse size variant for the shared primitive | MembersModal.tsx:93 |
| `AvatarFace.size` | `160` | Reuse size variant for the shared primitive | AccountSettingsModal.tsx:90 |
| `Icon.size` | `11` | Reuse size variant for the shared primitive | NewAgentPage.tsx:342 |
| `Icon.size` | `12` | Reuse size variant for the shared primitive | AgentForm.tsx:269; ChangesPanel.tsx:207; HomePage.tsx:194, 431; MessagePane.tsx:113, 117, 143; MessageRow.tsx:83; ModeSwitch.tsx:71; NewAgentPage.tsx:356; PlanCard.tsx:48; PortraitPanel.tsx:97, 102; QuestionCard.tsx:74; Sidebar.tsx:23; ToolCallRow.tsx:23, 46 |
| `Icon.size` | `13` | Reuse size variant for the shared primitive | ArchivedModal.tsx:33, 40, 43; ChangesPanel.tsx:156; CleanupCard.tsx:28, 32, 72; MessagePane.tsx:128, 145; TaskDetail.tsx:189; ToolCallRow.tsx:15; WorkspaceSettingsModal.tsx:150; menu.tsx:159 |
| `Icon.size` | `14` | Reuse size variant for the shared primitive | AgentPage.tsx:213, 286; AgentsPage.tsx:62, 77, 94, 205, 232; CodexSetupModal.tsx:39, 54, 74, 87; HomePage.tsx:98; MembersModal.tsx:66, 85, 87; MessageRow.tsx:128; ModeSwitch.tsx:71, 80; NewChannelModal.tsx:116, 128, 142; PlanCard.tsx:46, 82, 85; PortraitPanel.tsx:39; QuestionCard.tsx:133, 145; Sidebar.tsx:29; SkillsField.tsx:48, 68; TipCard.tsx:21; WorkspaceSwitcher.tsx:90; menu.tsx:154 |
| `Icon.size` | `15` | Reuse size variant for the shared primitive | AgentsPage.tsx:175; ArchivedModal.tsx:34, 44; FileCards.tsx:69; MembersModal.tsx:63; NewAgentPage.tsx:136, 284; NewChannelModal.tsx:113; Sidebar.tsx:229; TopBar.tsx:54; Viewer.tsx:111, 112, 113 |
| `Icon.size` | `16` | Reuse size variant for the shared primitive | AdminModal.tsx:58; AgentForm.tsx:330; AgentPage.tsx:101, 108, 170, 189, 190; AgentsPage.tsx:99; Composer.tsx:202, 226, 269; DetailsModal.tsx:84, 101, 105; EditAgentPage.tsx:60, 67, 86, 90; HomePage.tsx:129, 202; MentionPopover.tsx:17; MessageActions.tsx:36, 37; MessagePane.tsx:151, 153, 215; Modal.tsx:78; ModeSwitch.tsx:78; NewAgentPage.tsx:78, 86; NewChannelModal.tsx:87; PortraitPanel.tsx:50, 52, 136, 137, 140; QuestionCard.tsx:119, 121, 138; Select.tsx:17; SettingsModal.tsx:43; SkillsField.tsx:59; TaskDetail.tsx:98; TeamModal.tsx:63; Viewer.tsx:114; menu.tsx:100, 155 |
| `Icon.size` | `18` | Reuse size variant for the shared primitive | ActivityPage.tsx:148; AgentForm.tsx:68; AgentsPage.tsx:105; Composer.tsx:219, 221, 224; FileCards.tsx:62; HomePage.tsx:220, 303, 372, 462; LaptopBanners.tsx:33, 55, 82; NotificationBanner.tsx:11; PortraitPanel.tsx:80; Rail.tsx:99; SkillsField.tsx:75; TopBar.tsx:50, 51; Viewer.tsx:57, 100; WorkspaceSettingsModal.tsx:128; WorkspaceSwitcher.tsx:183, 190, 195, 220, 225 |
| `Icon.size` | `20` | Reuse size variant for the shared primitive | MembersModal.tsx:70; TaskList.tsx:27; TaskPage.tsx:47; Viewer.tsx:58; WorkspaceSwitcher.tsx:63, 72 |
| `Icon.size` | `22` | Reuse size variant for the shared primitive | AgentsPage.tsx:69 |
| `Icon.size` | `24` | Reuse size variant for the shared primitive | Rail.tsx:43 |
| `Icon.size` | `28` | Reuse size variant for the shared primitive | Viewer.tsx:60, 64 |
| `Icon.size` | `32` | Reuse size variant for the shared primitive | PortraitPanel.tsx:95 |
| `Icon.size` | `40` | Reuse size variant for the shared primitive | ActivityPage.tsx:176 |
| `Icon.size` | `56` | Reuse size variant for the shared primitive | AgentPage.tsx:331; PortraitPanel.tsx:29 |
| `path.strokeWidth` | `2.5` | Keep geometry; share if repeated in the same role | Icon.tsx:67 |
| `path.strokeWidth` | `3` | Keep geometry; share if repeated in the same role | Icon.tsx:79 |
| `path.strokeWidth` | `130` | Keep geometry; share if repeated in the same role | ChatBubblesIcon.tsx:33 |
| `ProviderLogo.size` | `18` | Reuse size variant for the shared primitive | NewAgentPage.tsx:260 |
| `ProviderLogo.size` | `20` | Reuse size variant for the shared primitive | AgentForm.tsx:295 |
| `rect.height` | `3.5` | Keep geometry; share if repeated in the same role | Icon.tsx:74 |
| `rect.height` | `4.67` | Keep geometry; share if repeated in the same role | Icon.tsx:72 |
| `rect.height` | `5` | Keep geometry; share if repeated in the same role | Icon.tsx:76 |
| `rect.height` | `6` | Keep geometry; share if repeated in the same role | Icon.tsx:73, 103 |
| `rect.height` | `7` | Keep geometry; share if repeated in the same role | Icon.tsx:44 |
| `rect.height` | `12` | Keep geometry; share if repeated in the same role | Icon.tsx:22, 69, 100 |
| `rect.height` | `13` | Keep geometry; share if repeated in the same role | Icon.tsx:54 |
| `rect.height` | `14` | Keep geometry; share if repeated in the same role | Icon.tsx:85 |
| `rect.height` | `16.4` | Keep geometry; share if repeated in the same role | Icon.tsx:8 |
| `rect.height` | `17` | Keep geometry; share if repeated in the same role | Icon.tsx:74 |
| `rect.height` | `18` | Keep geometry; share if repeated in the same role | Icon.tsx:50, 68, 79 |
| `rect.height` | `568` | Keep geometry; share if repeated in the same role | ChatBubblesIcon.tsx:21, 31 |
| `rect.width` | `4.67` | Keep geometry; share if repeated in the same role | Icon.tsx:72 |
| `rect.width` | `6` | Keep geometry; share if repeated in the same role | Icon.tsx:74 |
| `rect.width` | `7` | Keep geometry; share if repeated in the same role | Icon.tsx:44 |
| `rect.width` | `12` | Keep geometry; share if repeated in the same role | Icon.tsx:22, 100 |
| `rect.width` | `13` | Keep geometry; share if repeated in the same role | Icon.tsx:54 |
| `rect.width` | `14` | Keep geometry; share if repeated in the same role | Icon.tsx:74 |
| `rect.width` | `16.4` | Keep geometry; share if repeated in the same role | Icon.tsx:8 |
| `rect.width` | `17` | Keep geometry; share if repeated in the same role | Icon.tsx:73, 103 |
| `rect.width` | `18` | Keep geometry; share if repeated in the same role | Icon.tsx:50, 68, 69, 79 |
| `rect.width` | `20` | Keep geometry; share if repeated in the same role | Icon.tsx:76, 85 |
| `rect.width` | `568` | Keep geometry; share if repeated in the same role | ChatBubblesIcon.tsx:21, 31 |
| `SkelAvatarRow.size` | `26` | Keep geometry; share if repeated in the same role | TeamModal.tsx:68 |
| `SkelAvatarRow.size` | `28` | Keep geometry; share if repeated in the same role | CleanupCard.tsx:60 |
| `SkelAvatarRow.size` | `36` | Keep geometry; share if repeated in the same role | HomePage.tsx:59 |
| `SkelAvatarRow.size` | `40` | Keep geometry; share if repeated in the same role | NewChannelModal.tsx:147 |
| `TaskWork.size` | `18` | Keep geometry; share if repeated in the same role | TaskBoard.tsx:129; TaskList.tsx:43 |
| `TaskWork.size` | `22` | Keep geometry; share if repeated in the same role | HomePage.tsx:477 |
| `UserAvatar.size` | `36` | Reuse size variant for the shared primitive | Rail.tsx:111 |
| `UserAvatar.size` | `42` | Reuse size variant for the shared primitive | Rail.tsx:106 |
| `WorkspaceAvatar.size` | `16` | Reuse size variant for the shared primitive | HomePage.tsx:178; TaskPage.tsx:39 |
| `WorkspaceAvatar.size` | `18` | Reuse size variant for the shared primitive | TeamModal.tsx:91 |
| `WorkspaceAvatar.size` | `20` | Reuse size variant for the shared primitive | NewChannelModal.tsx:79 |
| `WorkspaceAvatar.size` | `32` | Reuse size variant for the shared primitive | WorkspaceSettingsModal.tsx:223 |
| `WorkspaceAvatar.size` | `36` | Reuse size variant for the shared primitive | WorkspaceSwitcher.tsx:72, 178 |
| `WorkspaceAvatar.size` | `64` | Reuse size variant for the shared primitive | WorkspaceSettingsModal.tsx:93 |

## Native controls and links

Each authored control is listed for migration. Existing shared CSS class use signals straightforward conversion to the planned component. Keep native behavior inside compound primitives such as segmented controls, navigation lists and menu rows.

### input

| Location | Class or accessible label | Decision |
| --- | --- | --- |
| AccountSettingsModal.tsx:80 | `field · Display name` | Reuse TextField variant |
| AccountSettingsModal.tsx:92 | `hidden · file` | Keep native control; share its wrapper or visual variants |
| AccountSettingsModal.tsx:128 | `sr-only · radio` | Keep native control; share its wrapper or visual variants |
| AccountSettingsModal.tsx:146 | `mt-1 · checkbox` | Keep native control; share its wrapper or visual variants |
| ActivityPage.tsx:71 | `checkbox` | Keep native control; share its wrapper or visual variants |
| AddWorkspaceModal.tsx:38 | `field mt-1 · Workspace name` | Reuse TextField variant |
| AgentForm.tsx:260 | `field mt-1` | Reuse TextField variant |
| AgentForm.tsx:273 | `hidden · file` | Keep native control; share its wrapper or visual variants |
| AgentForm.tsx:352 | `field mt-2 · Custom language` | Reuse TextField variant |
| AgentForm.tsx:394 | `mt-0.5 · checkbox` | Keep native control; share its wrapper or visual variants |
| AgentForm.tsx:409 | `mt-0.5 · checkbox` | Keep native control; share its wrapper or visual variants |
| AgentForm.tsx:434 | `field mt-1 · No limit` | Reuse TextField variant |
| AgentsPage.tsx:176 | `Search experts` | Keep native control; inspect inherited selector before moving |
| ChangesPanel.tsx:227 | `checkbox` | Keep native control; share its wrapper or visual variants |
| ChangesPanel.tsx:228 | `checkbox` | Keep native control; share its wrapper or visual variants |
| Composer.tsx:218 | `hidden · file` | Keep native control; share its wrapper or visual variants |
| Composer.tsx:273 | `Link address` | Merge into TextField with embedded leading/trailing controls |
| FolderPicker.tsx:28 | `field font-mono text-ui · Selected folder` | Reuse TextField variant |
| LimitsForm.tsx:107 | `field mono · Branch` | Reuse TextField variant |
| LimitsForm.tsx:132 | `field · Discussion rounds` | Reuse TextField variant |
| LimitsForm.tsx:137 | `field · Max turns per message` | Reuse TextField variant |
| LimitsForm.tsx:150 | `field details-short · Cost cap (USD)` | Reuse TextField variant |
| MembersModal.tsx:64 | `Search agents to add` | Merge into TextField with embedded leading/trailing controls |
| NewAgentPage.tsx:137 | `Search templates` | Keep native control; inspect inherited selector before moving |
| NewAgentPage.tsx:285 | `Search the import list` | Keep native control; inspect inherited selector before moving |
| NewAgentPage.tsx:333 | `sr-only · ˋImport ${c.name}ˋ` | Keep native control; share its wrapper or visual variants |
| NewChannelModal.tsx:88 | `Channel name` | Merge into TextField with embedded leading/trailing controls |
| NewChannelModal.tsx:99 | `field mono · Branch` | Reuse TextField variant |
| NewChannelModal.tsx:114 | `Search agents` | Merge into TextField with embedded leading/trailing controls |
| QuestionCard.tsx:146 | `ˋSomething else: ${q.question}ˋ` | Keep native control; inspect inherited selector before moving |
| TaskDetail.tsx:101 | `task-title-input · Title` | Reuse TextField variant |
| TaskDetail.tsx:111 | `Waiting on you` | Keep native control; share its wrapper or visual variants |
| TaskDetail.tsx:121 | `field font-mono text-ui · Branch` | Reuse TextField variant |
| TeamModal.tsx:95 | `field · Channel name` | Reuse TextField variant |
| TopBar.tsx:55 | `search-input · Search` | Reuse TextField variant |
| WorkspaceSettingsModal.tsx:94 | `hidden · file` | Keep native control; share its wrapper or visual variants |
| WorkspaceSettingsModal.tsx:103 | `field · Workspace name` | Reuse TextField variant |
| dialog.tsx:85 | `field mt-3 · d.opts.title` | Reuse TextField variant |
### button

| Location | Class or accessible label | Decision |
| --- | --- | --- |
| AccountSettingsModal.tsx:82 | `btn primary` | Reuse Button/LinkButton |
| AccountSettingsModal.tsx:94 | `btn · Upload photo` | Reuse Button/LinkButton |
| AccountSettingsModal.tsx:95 | `btn · Remove photo` | Reuse Button/LinkButton |
| AccountSettingsModal.tsx:101 | `ˋavatar-choice ${photo === value ? 'picked' : ''}ˋ · label` | Merge shared interactive Card framing; keep picker state semantics |
| AccountSettingsModal.tsx:111 | `btn primary · button` | Reuse Button/LinkButton |
| AccountSettingsModal.tsx:112 | `btn · Cancel` | Reuse Button/LinkButton |
| AccountSettingsModal.tsx:173 | `btn · Show tips again` | Reuse Button/LinkButton |
| ActivityPage.tsx:57 | `btn ml-auto · Mark all as read` | Reuse Button/LinkButton |
| ActivityPage.tsx:63 | `ˋact-tab ${filter === t.id ? 'active' : ''}ˋ` | Merge into Tabs with view-specific visual variant |
| ActivityPage.tsx:179 | `btn primary · Open the task` | Reuse Button/LinkButton |
| AddWorkspaceModal.tsx:42 | `btn · Cancel` | Reuse Button/LinkButton |
| AddWorkspaceModal.tsx:43 | `btn primary · Create workspace` | Reuse Button/LinkButton |
| AdminModal.tsx:51 | `admin-pick · button` | Keep composite action semantics; reuse a primitive for visual treatment |
| AdminModal.tsx:74 | `btn · Cancel` | Reuse Button/LinkButton |
| AdminModal.tsx:75 | `btn primary` | Reuse Button/LinkButton |
| AgentForm.tsx:68 | `icon-btn shrink-0 · Back to the form` | Reuse IconButton |
| AgentForm.tsx:76 | `btn primary · Done` | Reuse Button/LinkButton |
| AgentForm.tsx:269 | `identity-photo-remove · Remove photo` | Keep composite action semantics; reuse a primitive for visual treatment |
| AgentForm.tsx:271 | `btn w-full · Upload photo` | Reuse Button/LinkButton |
| AgentForm.tsx:272 | `link-btn text-ui · Reset to default` | Reuse Button/LinkButton |
| AgentForm.tsx:287 | `card pickable engine-card · blocked ? why : undefined` | Merge shared interactive Card framing; keep picker state semantics |
| AgentForm.tsx:330 | `icon-btn · Expand instructions` | Reuse IconButton |
| AgentForm.tsx:358 | `button` | Keep composite semantics; use Button if the row is a labeled action |
| AgentForm.tsx:452 | `btn primary` | Reuse Button/LinkButton |
| AgentPage.tsx:101 | `icon-btn · Previous page` | Reuse IconButton |
| AgentPage.tsx:105 | `pager-num` | Merge into Button variant; keep feature-specific semantics and layout |
| AgentPage.tsx:108 | `icon-btn · Next page` | Reuse IconButton |
| AgentPage.tsx:170 | `link-btn agent-editor-back · Back` | Reuse Button/LinkButton |
| AgentPage.tsx:189 | `btn · Message` | Reuse Button/LinkButton |
| AgentPage.tsx:190 | `btn primary · Edit Settings` | Reuse Button/LinkButton |
| AgentPage.tsx:201 | `btn small shrink-0 · Tidy memory` | Reuse Button/LinkButton |
| AgentPage.tsx:265 | `link-btn quiet truncate text-left text-sm` | Reuse Button/LinkButton |
| AgentPage.tsx:283 | `activity-row` | Keep feature navigation/content; compose Card or Button row styling |
| AgentPage.tsx:310 | `agent-activity flex items-center gap-2` | Keep feature navigation/content; compose Card or Button row styling |
| AgentsPage.tsx:61 | `btn small ml-auto inline-flex items-center gap-1.5` | Reuse Button/LinkButton |
| AgentsPage.tsx:64 | `btn small · Show all (` | Reuse Button/LinkButton |
| AgentsPage.tsx:68 | `card pickable agent-card new` | Merge shared interactive Card framing; keep picker state semantics |
| AgentsPage.tsx:93 | `link-btn text-ui font-bold inline-flex items-center gap-1` | Reuse Button/LinkButton |
| AgentsPage.tsx:104 | `btn agents-new primary inline-flex items-center gap-1.5` | Reuse Button/LinkButton |
| AgentsPage.tsx:126 | `card pickable agent-card · ˋOpen DM with ${agent.name}ˋ` | Merge shared interactive Card framing; keep picker state semantics |
| AgentsPage.tsx:172 | `tpl-chip` | Merge visual Pill; keep button behavior where interactive |
| AgentsPage.tsx:205 | `btn small primary tpl-create ml-auto · Create` | Reuse Button/LinkButton |
| AgentsPage.tsx:232 | `btn small primary tpl-create ml-auto · Create team` | Reuse Button/LinkButton |
| ApprovalCard.tsx:34 | `btn primary · Allow` | Reuse Button/LinkButton |
| ApprovalCard.tsx:35 | `btn · Allow this and remember a rule for it on the agent` | Reuse Button/LinkButton |
| ApprovalCard.tsx:36 | `btn danger · Deny` | Reuse Button/LinkButton |
| ArchivedModal.tsx:29 | `min-w-0 flex-1 text-left · ˋOpen #${c.title}ˋ` | Merge into Button variant; keep feature-specific semantics and layout |
| ArchivedModal.tsx:33 | `btn small · Unarchive` | Reuse Button/LinkButton |
| ArchivedModal.tsx:34 | `icon-btn · ˋDelete #${c.title}ˋ` | Reuse IconButton |
| ArchivedModal.tsx:43 | `btn small · Unarchive` | Reuse Button/LinkButton |
| ArchivedModal.tsx:44 | `icon-btn · ˋDelete ${t.title}ˋ` | Reuse IconButton |
| ChangesPanel.tsx:50 | `btn · Cancel` | Reuse Button/LinkButton |
| ChangesPanel.tsx:51 | `btn primary` | Reuse Button/LinkButton |
| ChangesPanel.tsx:111 | `btn mt-2 · Try again` | Reuse Button/LinkButton |
| ChangesPanel.tsx:138 | `btn mt-2 · Refresh` | Reuse Button/LinkButton |
| ChangesPanel.tsx:164 | `btn small · Refresh` | Reuse Button/LinkButton |
| ChangesPanel.tsx:176 | `btn primary · whyNot` | Reuse Button/LinkButton |
| ChangesPanel.tsx:178 | `btn · Open PR` | Reuse Button/LinkButton |
| ChangesPanel.tsx:179 | `btn · Remove worktree` | Reuse Button/LinkButton |
| ChangesPanel.tsx:206 | Inherited or plain | Merge segmented selection styling; preserve radio or pressed behavior |
| CleanupCard.tsx:27 | `btn small` | Reuse Button/LinkButton |
| CleanupCard.tsx:31 | `btn small primary` | Reuse Button/LinkButton |
| CleanupCard.tsx:34 | `btn small · Take a look` | Reuse Button/LinkButton |
| CleanupCard.tsx:64 | `min-w-0 flex-1 text-left · ˋOpen #${r.title}ˋ` | Merge into Button variant; keep feature-specific semantics and layout |
| CleanupCard.tsx:73 | `btn small` | Reuse Button/LinkButton |
| CodexSetupModal.tsx:45 | `btn primary · button` | Reuse Button/LinkButton |
| CodexSetupModal.tsx:61 | `btn primary · button` | Reuse Button/LinkButton |
| CodexSetupModal.tsx:73 | `btn · button` | Reuse Button/LinkButton |
| CodexSetupModal.tsx:74 | `btn primary inline-flex items-center gap-1.5 · Generate Image` | Reuse Button/LinkButton |
| CodexSetupModal.tsx:85 | `icon-btn · ˋCopy ${text}ˋ` | Reuse IconButton |
| Composer.tsx:200 | `icon-btn · f.label` | Reuse IconButton |
| Composer.tsx:212 | `ˋRemove image ${i + 1}ˋ` | Merge into IconButton variant; retain role-specific states |
| Composer.tsx:219 | `icon-btn composer-plus · Attach an image` | Reuse IconButton |
| Composer.tsx:221 | `icon-btn · Emoji` | Reuse IconButton |
| Composer.tsx:224 | `icon-btn · Mention an agent` | Reuse IconButton |
| Composer.tsx:226 | `send-btn · Send` | Merge into IconButton variant; retain role-specific states |
| Composer.tsx:267 | `icon-btn · Link` | Reuse IconButton |
| Composer.tsx:276 | `btn small · Remove` | Reuse Button/LinkButton |
| Composer.tsx:277 | `btn primary small · Save` | Reuse Button/LinkButton |
| DetailsModal.tsx:76 | `ˋtab ${tab === id ? 'active' : ''}ˋ` | Merge into Tabs with view-specific visual variant |
| DetailsModal.tsx:79 | `details-members` | Merge into Button variant; keep feature-specific semantics and layout |
| DetailsModal.tsx:100 | `details-row · working ? 'Agents are working here: wait, or press Stop first' : undefined` | Keep composite action semantics; reuse a primitive for visual treatment |
| DetailsModal.tsx:104 | `details-row text-danger` | Keep composite action semantics; reuse a primitive for visual treatment |
| DetailsModal.tsx:116 | `btn primary` | Reuse Button/LinkButton |
| DetailsModal.tsx:126 | `btn · Continue Editing` | Reuse Button/LinkButton |
| DetailsModal.tsx:127 | `btn danger · Discard Changes` | Reuse Button/LinkButton |
| DiscardChangesModal.tsx:13 | `btn · Continue Editing` | Reuse Button/LinkButton |
| DiscardChangesModal.tsx:14 | `btn danger · Discard Changes` | Reuse Button/LinkButton |
| EditAgentPage.tsx:60 | `link-btn agent-editor-back · Back` | Reuse Button/LinkButton |
| EditAgentPage.tsx:67 | `btn agent-editor-profile · View Profile` | Reuse Button/LinkButton |
| EditAgentPage.tsx:72 | `ˋtab ${tab === 'about' ? 'active' : ''}ˋ · About` | Merge into Tabs with view-specific visual variant |
| EditAgentPage.tsx:73 | `ˋtab ${tab === 'memory' ? 'active' : ''}ˋ · Memory` | Merge into Tabs with view-specific visual variant |
| EditAgentPage.tsx:74 | `ˋtab ${tab === 'summary' ? 'active' : ''}ˋ · Summary` | Merge into Tabs with view-specific visual variant |
| EditAgentPage.tsx:85 | `details-row · working ? 'Agents are working here: wait, or press Stop first' : undefined` | Keep composite action semantics; reuse a primitive for visual treatment |
| EditAgentPage.tsx:89 | `details-row text-danger` | Keep composite action semantics; reuse a primitive for visual treatment |
| EditAgentPage.tsx:102 | `btn primary` | Reuse Button/LinkButton |
| EmojiPicker.tsx:30 | `e` | Keep grid cell button and its keyboard behavior |
| FileCards.tsx:61 | `file-card-main · ˋOpen ${baseName(f.path)}ˋ` | Keep feature navigation/content; compose Card or Button row styling |
| FileCards.tsx:75 | `file-cards-more` | Merge into Button variant; keep feature-specific semantics and layout |
| FolderField.tsx:53 | `btn · Undo` | Reuse Button/LinkButton |
| FolderField.tsx:54 | `btn · Follow the workspace` | Reuse Button/LinkButton |
| FolderField.tsx:55 | `btn primary · Use this folder` | Reuse Button/LinkButton |
| FolderPicker.tsx:29 | `btn shrink-0 · button` | Reuse Button/LinkButton |
| HomePage.tsx:82 | `link-btn text-xs ml-auto · Dismiss` | Reuse Button/LinkButton |
| HomePage.tsx:104 | `ˋbtn small shrink-0 ${primary ? 'primary' : ''}ˋ` | Reuse Button/LinkButton |
| HomePage.tsx:126 | `link-btn text-ui ml-auto shrink-0 · Change` | Reuse Button/LinkButton |
| HomePage.tsx:129 | `btn primary assistant-cta · Message` | Reuse Button/LinkButton |
| HomePage.tsx:165 | `link-btn text-xs self-start · Show Getting started again` | Reuse Button/LinkButton |
| HomePage.tsx:182 | `link-btn · Try again` | Reuse Button/LinkButton |
| HomePage.tsx:202 | `link-btn text-ui ml-auto · View all` | Reuse Button/LinkButton |
| HomePage.tsx:219 | `home-row` | Keep feature navigation/content; compose Card or Button row styling |
| HomePage.tsx:255 | `button` | Merge segmented selection styling; preserve radio or pressed behavior |
| HomePage.tsx:312 | `link-btn quiet block max-w-full truncate text-left text-sm · #` | Reuse Button/LinkButton |
| HomePage.tsx:380 | `home-row · jobs.length === 1 ? ˋOpen ${jobs[0].conv.kind === 'group' ? ˋ#${jobs[0].conv.title}ˋ : 'the DM'}ˋ : ˋOpen DM with ${agent.name}ˋ` | Keep feature navigation/content; compose Card or Button row styling |
| HomePage.tsx:402 | `team-job · ˋOpen ${jobWhere(j.conv)}ˋ` | Keep feature navigation/content; compose Card or Button row styling |
| HomePage.tsx:461 | `link-btn · Create workspace` | Reuse Button/LinkButton |
| HomePage.tsx:469 | `home-row compact` | Keep feature navigation/content; compose Card or Button row styling |
| HomePage.tsx:482 | `link-btn text-ui mt-2` | Reuse Button/LinkButton |
| HomePage.tsx:485 | `link-btn · ˋ${ws.name}'s board, ${n} openˋ` | Reuse Button/LinkButton |
| LaptopBanners.tsx:38 | `btn primary small` | Reuse Button/LinkButton |
| LaptopBanners.tsx:59 | `btn primary small · Fix it…` | Reuse Button/LinkButton |
| LaptopBanners.tsx:60 | `btn small · Not now` | Reuse Button/LinkButton |
| LaptopBanners.tsx:88 | `btn small · Keep this laptop's` | Reuse Button/LinkButton |
| LaptopBanners.tsx:89 | `btn small · Keep` | Reuse Button/LinkButton |
| LaptopBanners.tsx:91 | `btn small · Try again` | Reuse Button/LinkButton |
| LimitsForm.tsx:98 | `btn` | Reuse Button/LinkButton |
| LimitsForm.tsx:157 | `btn primary · Save` | Reuse Button/LinkButton |
| MembersModal.tsx:66 | `icon-btn · Close search` | Reuse IconButton |
| MembersModal.tsx:69 | `add-member-row` | Keep composite action semantics; reuse a primitive for visual treatment |
| MembersModal.tsx:85 | `btn small inline-flex items-center gap-1 · Added` | Reuse Button/LinkButton |
| MembersModal.tsx:86 | `btn small inline-flex items-center gap-1 · ˋAdd ${a.name}ˋ` | Reuse Button/LinkButton |
| MemoryEditor.tsx:137 | `btn small · Retry` | Reuse Button/LinkButton |
| MemoryEditor.tsx:151 | `btn small shrink-0` | Reuse Button/LinkButton |
| MemoryEditor.tsx:157 | `ˋmem-file ${open === null ? 'active' : ''}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| MemoryEditor.tsx:161 | `ˋmem-file ${open === t.name ? 'active' : ''}ˋ · ˋ${folder}/${t.name}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| MemoryEditor.tsx:166 | `mem-file text-accent · + New topic` | Keep composite action semantics; reuse a primitive for visual treatment |
| MemoryEditor.tsx:176 | `btn small shrink-0 whitespace-nowrap danger · Delete topic` | Reuse Button/LinkButton |
| MemoryEditor.tsx:177 | `btn small shrink-0 whitespace-nowrap primary · Save topic` | Reuse Button/LinkButton |
| MemoryEditor.tsx:178 | `btn small shrink-0 whitespace-nowrap primary · Save` | Reuse Button/LinkButton |
| MentionPopover.tsx:11 | `ˋw-full text-left px-3 py-1.5 flex items-center gap-2 text-sm${i === selected ? ' bg-accent text-surface' : ''}ˋ` | Merge into Button variant; keep feature-specific semantics and layout |
| MessageActions.tsx:52 | `icon-btn · a.label` | Reuse IconButton |
| MessageActions.tsx:65 | `pill framed reaction · undo` | Merge visual Pill; keep button behavior where interactive |
| MessagePane.tsx:112 | `pill framed link min-w-0 · Open the task` | Merge visual Pill; keep button behavior where interactive |
| MessagePane.tsx:119 | `flex items-center gap-3 min-w-0 agent-link · primary ? ˋView ${primary.name}'s pageˋ : undefined` | Keep composite action semantics; reuse a primitive for visual treatment |
| MessagePane.tsx:127 | `ˋlink-btn quiet mr-2${target?.warning ? ' text-danger' : ''}ˋ · ˋ${target!.cwd}${target!.warning ? ˋ\n${target!.warning}ˋ : ''}ˋ` | Reuse Button/LinkButton |
| MessagePane.tsx:137 | `ˋpill framed num ${level === 'near' ? 'warn' : level === 'over' ? 'danger' : ''}ˋ · conv.maxCostUsd != null ? ˋSpent $${spent.toFixed(3)} of the $${conv.maxCostUsd.toFixed(2)} cost cap. Change the cap in Details.ˋ : ˋSpent so far: $${spent.toFixed(3)}. Set a cost cap in Details.ˋ` | Merge visual Pill; keep button behavior where interactive |
| MessagePane.tsx:143 | `btn danger · conv.kind === 'group' ? 'Stop every agent here: abort the running turns, drop queued work, and deny pending approvals. To stop one agent, use the × next to its name above the message box.' : 'Abort the running turn, drop queued work, and deny pending approvals'` | Reuse Button/LinkButton |
| MessagePane.tsx:145 | `btn inline-flex items-center gap-1 · ˋMembers: ${conv.members.length}ˋ` | Reuse Button/LinkButton |
| MessagePane.tsx:147 | `btn inline-flex items-center gap-1 · More` | Reuse Button/LinkButton |
| MessagePane.tsx:153 | `btn inline-flex items-center gap-1 · Details` | Reuse Button/LinkButton |
| MessagePane.tsx:186 | `summary-label · i.text` | Merge visual Pill; keep button behavior where interactive |
| MessagePane.tsx:191 | `link-btn · View summary` | Reuse Button/LinkButton |
| MessagePane.tsx:217 | `btn primary · Unarchive to reply` | Reuse Button/LinkButton |
| MessageRow.tsx:37 | `msg-image · ˋOpen ${img.name}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| MessageRow.tsx:58 | `task-link text-ui · Open task` | Keep composite action semantics; reuse a primitive for visual treatment |
| MessageRow.tsx:59 | `link-btn quiet text-xs ml-auto text-ink-muted` | Reuse Button/LinkButton |
| MessageRow.tsx:90 | `btn primary small · Reply` | Reuse Button/LinkButton |
| MessageRow.tsx:203 | `self-start · ˋView ${agent.name}'s pageˋ` | Merge into Button variant; keep feature-specific semantics and layout |
| MessageRow.tsx:209 | `agent-link font-black` | Keep composite action semantics; reuse a primitive for visual treatment |
| Modal.tsx:78 | `icon-btn shrink-0 · Close` | Reuse IconButton |
| ModeSwitch.tsx:19 | `MODE_HINTS[m]` | Merge segmented selection styling; preserve radio or pressed behavior |
| ModeSwitch.tsx:69 | `ˋmode-btn${value === 'plan' ? ' plan' : ''}ˋ · ˋMode: ${current.label}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| ModeSwitch.tsx:76 | `MODE_HINTS[m]` | Keep composite action semantics; reuse a primitive for visual treatment |
| NewAgentPage.tsx:78 | `link-btn agent-editor-back · Back` | Reuse Button/LinkButton |
| NewAgentPage.tsx:85 | `new-agent-tab` | Merge into Tabs with view-specific visual variant |
| NewAgentPage.tsx:155 | `card pickable tpl-small` | Merge shared interactive Card framing; keep picker state semantics |
| NewAgentPage.tsx:171 | `link-btn mt-4 text-ui · Teams are on the Agents page →` | Reuse Button/LinkButton |
| NewAgentPage.tsx:259 | `card pickable import-source` | Merge shared interactive Card framing; keep picker state semantics |
| NewAgentPage.tsx:290 | `link-btn text-ui · Select all` | Reuse Button/LinkButton |
| NewAgentPage.tsx:291 | `link-btn text-ui · Clear` | Reuse Button/LinkButton |
| NewAgentPage.tsx:306 | `btn primary · Import` | Reuse Button/LinkButton |
| NewAgentPage.tsx:341 | `imp-id · ˋCopy mind id ${c.key}ˋ` | Merge shared interactive Card framing; keep picker state semantics |
| NewChannelModal.tsx:24 | `KIND_HINTS[k]` | Merge segmented selection styling; preserve radio or pressed behavior |
| NewChannelModal.tsx:116 | `icon-btn · Clear search` | Reuse IconButton |
| NewChannelModal.tsx:140 | `btn small member-pick · on ? ˋRemove ${a.name}ˋ : ˋAdd ${a.name}ˋ` | Reuse Button/LinkButton |
| NewChannelModal.tsx:159 | `btn · Cancel` | Reuse Button/LinkButton |
| NewChannelModal.tsx:160 | `btn primary · submit` | Reuse Button/LinkButton |
| NotificationBanner.tsx:13 | `btn primary small · Turn on` | Reuse Button/LinkButton |
| NotificationBanner.tsx:14 | `btn small · Not now` | Reuse Button/LinkButton |
| PlanCard.tsx:49 | `link-btn quiet ml-auto` | Reuse Button/LinkButton |
| PlanCard.tsx:75 | `btn · Cancel` | Reuse Button/LinkButton |
| PlanCard.tsx:76 | `btn primary · Send back` | Reuse Button/LinkButton |
| PlanCard.tsx:81 | `btn primary · Carry it out; file edits don't ask first (⌘Enter)` | Reuse Button/LinkButton |
| PlanCard.tsx:83 | `btn · Carry it out, asking before each file edit` | Reuse Button/LinkButton |
| PlanCard.tsx:85 | `btn ml-auto · Keep planning` | Reuse Button/LinkButton |
| PortraitPanel.tsx:39 | `btn accent small · Stop` | Reuse Button/LinkButton |
| PortraitPanel.tsx:50 | `icon-btn · Previous portrait` | Reuse IconButton |
| PortraitPanel.tsx:52 | `icon-btn · Next portrait` | Reuse IconButton |
| PortraitPanel.tsx:53 | `link-btn · Select` | Reuse Button/LinkButton |
| PortraitPanel.tsx:56 | `link-btn · Try again` | Reuse Button/LinkButton |
| PortraitPanel.tsx:79 | `portrait-tool · title` | Merge into IconButton variant; retain role-specific states |
| PortraitPanel.tsx:94 | `card pickable portrait-option none · button` | Merge shared interactive Card framing; keep picker state semantics |
| PortraitPanel.tsx:100 | `card pickable portrait-option · ˋPortrait ${k + 1}ˋ` | Merge shared interactive Card framing; keep picker state semantics |
| PortraitPanel.tsx:136 | `male · Male` | Merge into Button variant; keep feature-specific semantics and layout |
| PortraitPanel.tsx:137 | `female · Female` | Merge into Button variant; keep feature-specific semantics and layout |
| PortraitPanel.tsx:139 | `icon-btn · Use another prompt` | Reuse IconButton |
| PortraitPanel.tsx:149 | `btn · Cancel` | Reuse Button/LinkButton |
| PortraitPanel.tsx:150 | `btn primary · Generate Image` | Reuse Button/LinkButton |
| QuestionCard.tsx:119 | `qc-icon-btn · Previous question` | Merge into IconButton variant; retain role-specific states |
| QuestionCard.tsx:121 | `qc-icon-btn · Next question` | Merge into IconButton variant; retain role-specific states |
| QuestionCard.tsx:131 | `ˋqc-row ${on ? 'on' : ''}ˋ · button` | Keep composite action semantics; reuse a primitive for visual treatment |
| QuestionCard.tsx:153 | `btn primary` | Reuse Button/LinkButton |
| QuestionCard.tsx:155 | `btn · Skip` | Reuse Button/LinkButton |
| QuestionCard.tsx:161 | `qc-decide · The agent goes with the options it recommends` | Keep composite action semantics; reuse a primitive for visual treatment |
| QuestionCard.tsx:174 | `link-btn quiet ml-auto · Show in chat` | Reuse Button/LinkButton |
| QueueStrip.tsx:26 | `queue-stop · ˋStop ${nameOf(id)}ˋ` | Merge into IconButton variant; retain role-specific states |
| Rail.tsx:41 | `ˋrail-item ${view === it.view ? 'active' : ''}ˋ · n ? ˋ${it.label}, ${n} unreadˋ : it.label` | Keep navigation primitive and its frame/selection semantics |
| Rail.tsx:97 | `ws-menu-item text-sm` | Keep navigation primitive and its frame/selection semantics |
| Rail.tsx:105 | `rail-me · Profile and account settings` | Keep navigation primitive and its frame/selection semantics |
| Select.tsx:14 | `ˋfield select-field ${className}ˋ · ariaLabel` | Merge into Button variant; keep feature-specific semantics and layout |
| SettingsModal.tsx:42 | `new-agent-tab` | Merge into Tabs with view-specific visual variant |
| Sidebar.tsx:22 | `sb-section-toggle` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:29 | `sb-section-action · a.label` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:54 | `sb-hint-btn` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:163 | `rowClass(c)` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:173 | `ˋ${rowClass(c)} tallˋ` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:203 | `sb-item` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:221 | `sb-item` | Keep navigation primitive and its frame/selection semantics |
| Sidebar.tsx:228 | `sb-item` | Keep navigation primitive and its frame/selection semantics |
| SkillsField.tsx:47 | `link-btn text-ui inline-flex items-center gap-1 · button` | Reuse Button/LinkButton |
| SkillsField.tsx:67 | `icon-btn shrink-0 · ˋRemove ${lastPart(p)}ˋ` | Reuse IconButton |
| SummaryPanel.tsx:92 | `btn small · Edit` | Reuse Button/LinkButton |
| SummaryPanel.tsx:105 | `btn · Cancel` | Reuse Button/LinkButton |
| SummaryPanel.tsx:106 | `ˋbtn ${main ? 'primary' : ''}ˋ · button` | Reuse Button/LinkButton |
| SwitchNotice.tsx:44 | `btn small · Cancel switch` | Reuse Button/LinkButton |
| TaskBits.tsx:52 | `ˋtask-link ${className}ˋ · ˋOpen #${conv.title}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| TaskBits.tsx:70 | `btn small` | Reuse Button/LinkButton |
| TaskBoard.tsx:50 | `icon-btn ml-auto · ˋNew task in ${col.label}ˋ` | Reuse IconButton |
| TaskDetail.tsx:98 | `icon-btn ml-auto · Close` | Reuse IconButton |
| TaskDetail.tsx:151 | `btn · View changes` | Reuse Button/LinkButton |
| TaskDetail.tsx:159 | `btn ml-auto · Edit` | Reuse Button/LinkButton |
| TaskDetail.tsx:167 | `btn · Cancel` | Reuse Button/LinkButton |
| TaskDetail.tsx:168 | `btn primary · Save` | Reuse Button/LinkButton |
| TaskDetail.tsx:175 | `task-desc-empty · Add a description…` | Keep composite action semantics; reuse a primitive for visual treatment |
| TaskDetail.tsx:183 | `btn · Cancel` | Reuse Button/LinkButton |
| TaskDetail.tsx:184 | `btn primary · Create task` | Reuse Button/LinkButton |
| TaskDetail.tsx:189 | `btn ml-auto · task!.conversationId ? 'Archives its channel too' : undefined` | Reuse Button/LinkButton |
| TaskDetail.tsx:190 | `btn danger · task!.conversationId ? 'Deletes its channel too' : undefined` | Reuse Button/LinkButton |
| TaskList.tsx:27 | `icon-btn task-add ml-auto · ˋNew task in ${col.label}ˋ` | Reuse IconButton |
| TaskPage.tsx:27 | `btn primary mt-4 · Create workspace` | Reuse Button/LinkButton |
| TaskPage.tsx:47 | `task-tab` | Merge into Tabs with view-specific visual variant |
| TaskPage.tsx:49 | `btn primary task-new ml-auto · New task` | Reuse Button/LinkButton |
| TeamModal.tsx:63 | `icon-btn shrink-0 · Close` | Reuse IconButton |
| TeamModal.tsx:105 | `link-btn · Create a workspace` | Reuse Button/LinkButton |
| TeamModal.tsx:111 | `btn · Cancel` | Reuse Button/LinkButton |
| TeamModal.tsx:112 | `btn primary` | Reuse Button/LinkButton |
| TipCard.tsx:21 | `icon-btn shrink-0 · Close tip` | Reuse IconButton |
| ToolCallRow.tsx:22 | Inherited or plain | Keep composite semantics; use Button if the row is a labeled action |
| ToolCallRow.tsx:45 | `tool-group-head` | Keep composite action semantics; reuse a primitive for visual treatment |
| TopBar.tsx:50 | `Back` | Merge into IconButton frame variant |
| TopBar.tsx:51 | `Forward` | Merge into IconButton frame variant |
| TopBar.tsx:82 | `ˋsearch-hit ${i === active ? 'active' : ''}ˋ` | Keep composite action semantics; reuse a primitive for visual treatment |
| Viewer.tsx:58 | `lightbox-btn · Close` | Merge into IconButton variant; retain role-specific states |
| Viewer.tsx:60 | `lightbox-nav left · Previous image` | Merge into IconButton variant; retain role-specific states |
| Viewer.tsx:64 | `lightbox-nav right · Next image` | Merge into IconButton variant; retain role-specific states |
| Viewer.tsx:107 | `Preview` | Merge segmented selection styling; preserve radio or pressed behavior |
| Viewer.tsx:108 | `Source` | Merge segmented selection styling; preserve radio or pressed behavior |
| Viewer.tsx:113 | `icon-btn · More actions` | Reuse IconButton |
| Viewer.tsx:114 | `icon-btn · Close` | Reuse IconButton |
| WorkspaceSettingsModal.tsx:96 | `btn · Upload logo` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:97 | `btn · Remove logo` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:104 | `btn primary · Save name` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:110 | `btn danger · Delete workspace` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:124 | `btn primary` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:130 | `btn small` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:139 | `btn primary · Fix it…` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:164 | `btn small shrink-0 · Retry` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:194 | `btn small · ˋRemove the worktree for ${w.branch}ˋ` | Reuse Button/LinkButton |
| WorkspaceSettingsModal.tsx:207 | `btn small · ˋRemove ${p}ˋ` | Reuse Button/LinkButton |
| WorkspaceSwitcher.tsx:62 | `ws-stack · Create workspace` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:70 | `ws-stack · current ? ˋWorkspace: ${current.name}. Switch workspaceˋ : 'Choose a workspace'` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:88 | `ws-name · current ? tooltip(current) : undefined` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:176 | `ws-menu-item · tooltip(w)` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:189 | `ws-menu-item` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:194 | `ws-menu-item` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:220 | `sb-head-action · Create` | Keep navigation primitive and its frame/selection semantics |
| WorkspaceSwitcher.tsx:224 | `ws-menu-item` | Keep navigation primitive and its frame/selection semantics |
| dialog.tsx:89 | `btn · button` | Reuse Button/LinkButton |
| dialog.tsx:91 | `ˋbtn ${c.danger ? 'danger' : i === 0 ? 'primary' : ''}ˋ · button` | Reuse Button/LinkButton |
| dialog.tsx:93 | `ˋbtn ${danger ? 'danger' : 'primary'}ˋ · submit` | Reuse Button/LinkButton |
| menu.tsx:97 | `ˋmore-btn ${className}ˋ · label` | Merge into IconButton variant; retain role-specific states |
| menu.tsx:151 | `ˋctx-item ${active === i ? 'active' : ''} ${it.danger ? 'danger' : ''}ˋ · button` | Keep composite action semantics; reuse a primitive for visual treatment |
### textarea

| Location | Class or accessible label | Decision |
| --- | --- | --- |
| AgentForm.tsx:72 | `field expand-field · title` | Reuse TextArea variant |
| AgentForm.tsx:262 | `field mt-1 · e.g. “QA: tests features, finds bugs”` | Reuse TextArea variant |
| AgentForm.tsx:332 | `field mt-1 · INSTRUCTIONS_HINT` | Reuse TextArea variant |
| AgentForm.tsx:371 | `field mt-2 · Custom tone` | Reuse TextArea variant |
| AgentForm.tsx:402 | `field mono mt-1` | Reuse TextArea variant |
| AgentForm.tsx:405 | `field mono mt-1` | Reuse TextArea variant |
| MemoryEditor.tsx:170 | `field font-mono mem-text · indexName` | Reuse TextArea variant |
| MemoryEditor.tsx:172 | `field font-mono mem-text · open` | Reuse TextArea variant |
| MessageRow.tsx:88 | `Reply to the question` | Merge inline editing into TextArea |
| PlanCard.tsx:67 | `field · What should change in the plan` | Reuse TextArea variant |
| PortraitPanel.tsx:145 | `field prompt-field · Prompt` | Reuse TextArea variant |
| SummaryPanel.tsx:102 | `field · label` | Reuse TextArea variant |
| TaskDetail.tsx:163 | `field font-mono text-ui · Description` | Reuse TextArea variant |
### a

| Location | Class or accessible label | Decision |
| --- | --- | --- |
| ChangesPanel.tsx:96 | `task-link` | Keep semantic link; preserve navigation |
| FileCards.tsx:69 | `icon-btn · ˋDownload ${baseName(f.path)}ˋ` | Reuse IconButton |
| TaskBoard.tsx:127 | `task-link shrink-0 · PR` | Keep semantic link; preserve navigation |
| TaskDetail.tsx:152 | `btn · Open pull request ↗` | Reuse Button/LinkButton |
| Viewer.tsx:57 | `lightbox-btn · Open in new tab` | Keep semantic link; preserve navigation |
| Viewer.tsx:111 | `icon-btn · Open in new tab` | Reuse IconButton |
| Viewer.tsx:112 | `icon-btn · Download` | Reuse IconButton |
| Viewer.tsx:122 | `underline · Download it` | Keep semantic link; preserve navigation |

## CSS class inventory

Every declared selector class is listed. Blank TSX reference is a deletion **candidate** only. A selector can be stateful, derived by concatenation, applied by TypeScript or HTML, embedded on dynamic content, or used as part of a compound selector. Verify the usage before removing it. CSS references count selector mentions and are grouped by source file.

| Class | TSX sources with literal reference | Decision | CSS locations |
| --- | --- | --- | --- |
| `act-card` | ActivityPage.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:302, 316, 349, 394, 856, 857, 858, 859, 861, 865, 868, 869 |
| `act-day` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:852, 854, 855 |
| `act-dot` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:866 |
| `act-empty` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:391 |
| `act-empty-icon` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:394 |
| `act-empty-list` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:392, 393, 394 |
| `act-list` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:851 |
| `act-list-head` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:843 |
| `act-list-pane` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:842, 873 |
| `act-more` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:867 |
| `act-name` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:860, 861 |
| `act-page` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:838, 839, 872 |
| `act-place` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:863 |
| `act-tab` | ActivityPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:302, 334, 346, 845, 846, 847 |
| `act-tab-count` | ActivityPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:374, 392, 848 |
| `act-tabs` | ActivityPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:844, 1220 |
| `act-text` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:864, 865 |
| `act-toolbar` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:849 |
| `act-unreads` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:850 |
| `act-when` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:862 |
| `activity-cost` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:449 |
| `activity-meta` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:444 |
| `activity-row` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:442, 443; theme.css:302 |
| `activity-text` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:448 |
| `activity-when` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:447 |
| `activity-where` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:445, 446 |
| `add` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:945 |
| `add-member-icon` | MembersModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1111, 1112 |
| `add-member-row` | MembersModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1109, 1110, 1111 |
| `admin-note` | AdminModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:345, 346 |
| `admin-pick` | AdminModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:341, 342, 343, 344; theme.css:302 |
| `admin-picks` | AdminModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:340 |
| `agent-activity` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:439; theme.css:302, 899, 900, 901 |
| `agent-card` | AgentsPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:248, 249, 250, 251, 254 |
| `agent-card-desc` | AgentsPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:255 |
| `agent-card-name` | AgentsPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:253, 254 |
| `agent-card-plus` | AgentsPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:251, 252; theme.css:302 |
| `agent-card-wrap` | AgentsPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:247, 257, 258; theme.css:349 |
| `agent-editor` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:56, 66, 69, 71, 72, 73, 74 |
| `agent-editor-back` | AgentPage.tsx, EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:58 |
| `agent-editor-body` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:62, 82, 146 |
| `agent-editor-card` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:65 |
| `agent-editor-foot` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:67, 68 |
| `agent-editor-head` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:59 |
| `agent-editor-inner` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:57, 145 |
| `agent-editor-profile` | EditAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:61 |
| `agent-editor-side` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:77, 78, 79, 80, 83 |
| `agent-editor-title` | EditAgentPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:60 |
| `agent-form` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:699, 748, 749, 768, 769 |
| `agent-form-main` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:700, 701 |
| `agent-grid` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:246 |
| `agent-link` | MessagePane.tsx, MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:902, 903, 904 |
| `agent-link-name` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:904 |
| `agent-live` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:256 |
| `agent-profile` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:413, 417, 454 |
| `agent-row` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:245 |
| `agent-section` | AgentForm.tsx, SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:730, 731 |
| `agent-section-head` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:731, 733 |
| `agents-count` | AgentsPage.tsx | Merge as Pill or status indicator variant | index.css:237 |
| `agents-inner` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:233, 234 |
| `agents-page` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:232 |
| `agents-sec-head` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:238, 239 |
| `agents-sort-select` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:243 |
| `agents-title` | AgentsPage.tsx, TaskPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:235; theme.css:773 |
| `app-badge` | AgentPage.tsx, AgentsPage.tsx, Sidebar.tsx | Merge as Pill or status indicator variant | index.css:379, 380, 381 |
| `app-page` | App.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:55, 266; theme.css:909, 910, 911 |
| `app-stage` | App.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:908 |
| `approval-card` | ApprovalCard.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:689, 690, 691, 692 |
| `archived-bar` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1208 |
| `ask-card` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1072, 1073, 1074 |
| `ask-reply` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:961, 962, 963 |
| `assistant-card` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:277, 288, 290, 291, 293, 295 |
| `assistant-card-body` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:289, 290, 291, 293 |
| `assistant-cta` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:292 |
| `assistant-face` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:293, 294, 295 |
| `avatar-choice` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 694, 695, 696, 697 |
| `avatar-more` | DetailsModal.tsx | Merge as Pill or status indicator variant | theme.css:658 |
| `avatar-stack` | DetailsModal.tsx, LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:651, 656, 657, 663, 664, 665, 666 |
| `avatar-wrap` | Avatar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:903, 918 |
| `banner-stack` | App.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:953, 954 |
| `branch-chip` | ChangesPanel.tsx, TaskBoard.tsx, TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:810 |
| `btn` | AccountSettingsModal.tsx, ActivityPage.tsx, AddWorkspaceModal.tsx, AdminModal.tsx, AgentForm.tsx, AgentPage.tsx, AgentsPage.tsx, ApprovalCard.tsx, ArchivedModal.tsx, ChangesPanel.tsx, CleanupCard.tsx, CodexSetupModal.tsx, Composer.tsx, DetailsModal.tsx, DiscardChangesModal.tsx, EditAgentPage.tsx, FolderField.tsx, FolderPicker.tsx, HomePage.tsx, LaptopBanners.tsx, LimitsForm.tsx, MembersModal.tsx, MemoryEditor.tsx, MessagePane.tsx, MessageRow.tsx, NewAgentPage.tsx, NewChannelModal.tsx, NotificationBanner.tsx, PlanCard.tsx, PortraitPanel.tsx, QuestionCard.tsx, SummaryPanel.tsx, SwitchNotice.tsx, TaskBits.tsx, TaskDetail.tsx, TaskPage.tsx, TeamModal.tsx, WorkspaceSettingsModal.tsx, dialog.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:68, 79, 223, 224, 241, 405, 422; theme.css:302, 314, 349, 394, 619, 623, 635, 636, 637, 638, 639, 640, 641, 750, 751, 780, 959, 990, 1007, 1015, 1017, 1024, 1026, 1028, 1029, 1030, 1210, 1213 |
| `cap` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1065 |
| `card` | AccountSettingsModal.tsx, AgentForm.tsx, AgentPage.tsx, AgentsPage.tsx, HomePage.tsx, NewAgentPage.tsx, PortraitPanel.tsx, Skeleton.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:302, 315, 316, 394, 1034, 1035, 1036, 1037, 1038, 1039, 1040 |
| `chg-add` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:948 |
| `chg-del` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:949 |
| `chg-diff` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:943, 944, 945, 946, 947 |
| `chg-file` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 940, 941, 942 |
| `chg-note` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:950 |
| `cleanup-card` | CleanupCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1209, 1210 |
| `cleanup-row` | ArchivedModal.tsx, CleanupCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1211, 1212, 1213 |
| `codex-output` | CodexSetupModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:406 |
| `codex-step-mark` | CodexSetupModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:402, 403, 404 |
| `codex-steps` | CodexSetupModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:398, 399, 400, 401, 403, 404, 405 |
| `composer` | Composer.tsx, MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 503, 504, 505 |
| `composer-bar` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:547, 549 |
| `composer-input` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:506, 507, 508, 509, 510, 511, 512, 513, 514, 515 |
| `composer-plus` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:548 |
| `composer-sep` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:546 |
| `composer-thumb` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:520, 521, 522 |
| `composer-tools` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:516, 529, 549 |
| `copy-code` | CodexSetupModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:407, 408, 409 |
| `cost-bar` | AgentPage.tsx, HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:889, 890 |
| `cost-list` | AgentPage.tsx, HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:450, 451 |
| `cost-row` | AgentPage.tsx, HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:301, 451; theme.css:887, 890 |
| `cost-track` | AgentPage.tsx, HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:888 |
| `ctx-check` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1083 |
| `ctx-hint` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1090, 1091 |
| `ctx-icon` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1085, 1086, 1088 |
| `ctx-item` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:302, 1078, 1079, 1080, 1081, 1082, 1084, 1086, 1087, 1088, 1091 |
| `ctx-menu` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:365, 392, 1077, 1084, 1087 |
| `ctx-sep` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1093 |
| `ctx-text` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1089 |
| `ctx-toast` | menu.tsx | Reuse existing shared primitive and style tokens | theme.css:1094 |
| `dark-scroll` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1204, 1205, 1219 |
| `del` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:946 |
| `details-body` | DetailsModal.tsx, NewChannelModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:557 |
| `details-card` | ChangesPanel.tsx, DetailsModal.tsx, EditAgentPage.tsx, FolderField.tsx, LimitsForm.tsx, NewChannelModal.tsx, SummaryPanel.tsx, UsagePanel.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:71, 73, 74; theme.css:560, 561 |
| `details-card-title` | LimitsForm.tsx, NewChannelModal.tsx, SummaryPanel.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:567 |
| `details-field` | LimitsForm.tsx, NewChannelModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:568, 569, 572 |
| `details-grid` | LimitsForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:569, 571, 572 |
| `details-label` | LimitsForm.tsx, NewChannelModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:570 |
| `details-members` | DetailsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:649, 650, 651, 656, 657 |
| `details-row` | DetailsModal.tsx, EditAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 562, 563, 564, 565 |
| `details-short` | LimitsForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:573 |
| `details-stack` | ChangesPanel.tsx, DetailsModal.tsx, EditAgentPage.tsx, NewChannelModal.tsx, SummaryPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:69, 72; theme.css:558, 559 |
| `details-summary` | SummaryPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:574, 575, 576 |
| `details-tabs` | DetailsModal.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:648 |
| `dialog-body` | dialog.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:956, 957 |
| `discard-card` | DetailsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:136 |
| `discard-overlay` | DetailsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:135 |
| `dots` | LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:669, 670, 671, 675 |
| `drop-line` | Sidebar.tsx, TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:805, 1115 |
| `emoji-picker` | EmojiPicker.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 375, 392, 530, 531, 532 |
| `empty` | ChangesPanel.tsx, MessagePane.tsx, SummaryPanel.tsx, WorkspaceSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1044, 1047 |
| `empty-text` | ChangesPanel.tsx, MessagePane.tsx, SummaryPanel.tsx, WorkspaceSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1046 |
| `empty-title` | ChangesPanel.tsx, MessagePane.tsx, SummaryPanel.tsx, WorkspaceSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1045 |
| `engine-card` | AgentForm.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:723, 724, 728 |
| `engine-card-name` | AgentForm.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:725 |
| `engine-card-sub` | AgentForm.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:726 |
| `engine-grid` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:722 |
| `engine-radio` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:727, 728, 729 |
| `expand-body` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:745 |
| `expand-field` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:746 |
| `expand-foot` | AgentForm.tsx, PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:747 |
| `expand-modal` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:744 |
| `female` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:764, 766 |
| `field` | AccountSettingsModal.tsx, AddWorkspaceModal.tsx, AgentForm.tsx, FolderPicker.tsx, LimitsForm.tsx, MemoryEditor.tsx, NewChannelModal.tsx, PlanCard.tsx, PortraitPanel.tsx, Select.tsx, SummaryPanel.tsx, TaskDetail.tsx, TeamModal.tsx, WorkspaceSettingsModal.tsx, dialog.tsx | Merge as shared field variant or keep shared Select | theme.css:302, 622, 624, 625, 626, 627, 629, 768, 769 |
| `file-card` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:302, 1158, 1159, 1160, 1164, 1189 |
| `file-card-icon` | FileCards.tsx, Viewer.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1163, 1164 |
| `file-card-main` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1161, 1162 |
| `file-card-meta` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1166 |
| `file-card-name` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1165 |
| `file-cards` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1157 |
| `file-cards-more` | FileCards.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:1167, 1168 |
| `file-code` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1184 |
| `file-frame` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1182 |
| `file-md` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1183, 1190, 1191, 1192, 1193 |
| `file-panel` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1177 |
| `file-panel-body` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1179 |
| `file-panel-head` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1178 |
| `file-panel-note` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1180 |
| `file-panel-wrap` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1176 |
| `file-table` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1186, 1187, 1188 |
| `file-table-wrap` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1185 |
| `form-actions` | AgentForm.tsx, EditAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:66, 78, 79, 80, 137 |
| `highlight` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:397, 660 |
| `hint` | AgentForm.tsx, LimitsForm.tsx, NewChannelModal.tsx, PortraitPanel.tsx, SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:624, 748 |
| `hint-box` | AgentsPage.tsx, SwitchNotice.tsx, TipCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1043 |
| `hljs` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | code.css:4 |
| `hljs-addition` | — | Check compound or generated usage before deletion | code.css:17 |
| `hljs-attr` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-attribute` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-built_in` | — | Check compound or generated usage before deletion | code.css:9 |
| `hljs-bullet` | — | Check compound or generated usage before deletion | code.css:14 |
| `hljs-code` | — | Check compound or generated usage before deletion | code.css:10 |
| `hljs-comment` | — | Check compound or generated usage before deletion | code.css:10 |
| `hljs-deletion` | — | Check compound or generated usage before deletion | code.css:18 |
| `hljs-doctag` | — | Check compound or generated usage before deletion | code.css:5 |
| `hljs-emphasis` | — | Check compound or generated usage before deletion | code.css:15 |
| `hljs-formula` | — | Check compound or generated usage before deletion | code.css:10 |
| `hljs-keyword` | — | Check compound or generated usage before deletion | code.css:5 |
| `hljs-literal` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-meta` | — | Check compound or generated usage before deletion | code.css:5, 7, 8 |
| `hljs-name` | — | Check compound or generated usage before deletion | code.css:11 |
| `hljs-number` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-operator` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-quote` | — | Check compound or generated usage before deletion | code.css:11 |
| `hljs-regexp` | — | Check compound or generated usage before deletion | code.css:8 |
| `hljs-section` | — | Check compound or generated usage before deletion | code.css:13 |
| `hljs-selector-attr` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-selector-class` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-selector-id` | — | Check compound or generated usage before deletion | code.css:7 |
| `hljs-selector-pseudo` | — | Check compound or generated usage before deletion | code.css:11 |
| `hljs-selector-tag` | — | Check compound or generated usage before deletion | code.css:11 |
| `hljs-string` | — | Check compound or generated usage before deletion | code.css:8 |
| `hljs-strong` | — | Check compound or generated usage before deletion | code.css:16 |
| `hljs-subst` | — | Check compound or generated usage before deletion | code.css:12 |
| `hljs-symbol` | — | Check compound or generated usage before deletion | code.css:9 |
| `hljs-template-tag` | — | Check compound or generated usage before deletion | code.css:5 |
| `hljs-template-variable` | — | Check compound or generated usage before deletion | code.css:5 |
| `hljs-title` | — | Check compound or generated usage before deletion | code.css:6 |
| `hljs-type` | — | Check compound or generated usage before deletion | code.css:5 |
| `hljs-variable` | — | Check compound or generated usage before deletion | code.css:5, 7 |
| `home-boards` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:302, 303, 304 |
| `home-card` | HomePage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:301, 307 |
| `home-card-head` | HomePage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:308, 309, 310 |
| `home-clear` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:347 |
| `home-clear-mark` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:348 |
| `home-counts-3` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:357 |
| `home-empty` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:349, 350 |
| `home-lead` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:297 |
| `home-live` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:321, 327 |
| `home-live-dot` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:322 |
| `home-main` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:275, 305 |
| `home-row` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:313, 314, 315; theme.css:302 |
| `home-row-name` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:317, 324 |
| `home-row-text` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:319 |
| `home-row-top` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:316 |
| `home-row-when` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:318 |
| `home-rows` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:311, 312 |
| `home-side` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:276, 306 |
| `home-stat-sub` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:358 |
| `home-sub` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:359 |
| `home-task-count` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:352, 353, 354, 360 |
| `home-task-count-label` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:355 |
| `home-task-count-num` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:356 |
| `home-task-counts` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:351, 360 |
| `home-tile` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:320 |
| `hover-time` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:480, 481 |
| `hunk` | ChangesPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:947 |
| `icon-btn` | AgentForm.tsx, AgentPage.tsx, ArchivedModal.tsx, CodexSetupModal.tsx, Composer.tsx, FileCards.tsx, MembersModal.tsx, MessageActions.tsx, Modal.tsx, NewChannelModal.tsx, PortraitPanel.tsx, SkillsField.tsx, TaskBoard.tsx, TaskDetail.tsx, TaskList.tsx, TeamModal.tsx, TipCard.tsx, Viewer.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:96, 388, 409; theme.css:302, 314, 394, 516, 549, 550, 551, 817, 818, 894, 1105, 1106 |
| `identity-fields` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:704, 705 |
| `identity-photo` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:706, 707 |
| `identity-photo-frame` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:709 |
| `identity-photo-label` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:708 |
| `identity-photo-remove` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 711, 712 |
| `identity-row` | AgentForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:703, 720 |
| `imp-avatar` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:191 |
| `imp-body` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:192 |
| `imp-card` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:186, 187, 188, 189, 197, 198, 214, 215, 216, 217 |
| `imp-check` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:213, 214, 215, 216, 217; theme.css:302 |
| `imp-cog` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:204, 205, 206, 209 |
| `imp-cog-label` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:208, 209 |
| `imp-cog-num` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:207 |
| `imp-count` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:182 |
| `imp-desc` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:194 |
| `imp-facts` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:195, 196 |
| `imp-grid` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:185 |
| `imp-id` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:198, 199, 200, 201; theme.css:302 |
| `imp-name` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:193 |
| `imp-search` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:181 |
| `imp-skel` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:210, 218 |
| `imp-toolbar` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:180, 183 |
| `import-source` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:177; theme.css:302 |
| `import-source-hint` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:179 |
| `import-source-name` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:178; theme.css:921 |
| `import-sources` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:176 |
| `is-home` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:274, 275, 276, 277, 279 |
| `job-line` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:334 |
| `job-place` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:337 |
| `job-said` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:338 |
| `job-where` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:335, 336 |
| `lightbox` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1169, 1170, 1189 |
| `lightbox-bar` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1171 |
| `lightbox-btn` | Viewer.tsx | Merge into shared button variant; preserve dedicated state CSS | theme.css:302, 314, 394, 1172, 1173 |
| `lightbox-nav` | Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1173, 1174, 1175, 1189 |
| `link-box` | Composer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:375, 392, 517, 518, 519 |
| `link-btn` | AgentForm.tsx, AgentPage.tsx, AgentsPage.tsx, DetailsModal.tsx, EditAgentPage.tsx, HomePage.tsx, MessagePane.tsx, MessageRow.tsx, NewAgentPage.tsx, PlanCard.tsx, PortraitPanel.tsx, QuestionCard.tsx, SkillsField.tsx, TeamModal.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:97, 183, 303, 310; theme.css:302, 457, 458, 460, 461, 650, 707 |
| `live-bubble` | LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:667, 668 |
| `live-row` | LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:371, 392, 662 |
| `male` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:763, 765 |
| `me-menu` | Rail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:376, 392, 454, 879, 880, 881, 883, 884, 885 |
| `mem-editor` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1132, 1145, 1146, 1147, 1148 |
| `mem-file` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1137, 1139, 1140, 1141, 1142 |
| `mem-files` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1136 |
| `mem-grid` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1133, 1146, 1149 |
| `mem-note` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1138 |
| `mem-side` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1135, 1137, 1147, 1149 |
| `mem-text` | MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1143, 1148 |
| `mem-warn` | AgentPage.tsx, MemoryEditor.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1131 |
| `member-item` | MembersModal.tsx, NewChannelModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1023, 1024, 1026 |
| `mention` | — | Check compound or generated usage before deletion | theme.css:515 |
| `mention-pop` | MentionPopover.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:375, 392, 1092 |
| `modal-backdrop` | Modal.tsx | Reuse existing shared primitive and style tokens | index.css:46, 47 |
| `modal-body` | AddWorkspaceModal.tsx, PortraitPanel.tsx, TeamModal.tsx | Reuse existing shared primitive and style tokens | index.css:51 |
| `modal-box` | Modal.tsx | Reuse existing shared primitive and style tokens | index.css:48 |
| `modal-head` | AgentForm.tsx, Modal.tsx | Reuse existing shared primitive and style tokens | index.css:49 |
| `modal-title` | AgentForm.tsx, Modal.tsx | Reuse existing shared primitive and style tokens | index.css:50 |
| `mode-btn` | ModeSwitch.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 314, 394, 535, 536, 537, 538 |
| `mode-check` | ModeSwitch.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:545 |
| `mode-menu` | ModeSwitch.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:533, 534 |
| `mode-pop` | ModeSwitch.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 368, 392, 539, 540, 541, 542 |
| `mode-text` | ModeSwitch.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:543, 544 |
| `more-btn` | menu.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:257, 258; theme.css:302, 314, 349, 394, 868, 869, 1024, 1095, 1096, 1116, 1117, 1118, 1119, 1122, 1123, 1124, 1125 |
| `msg-actions` | MessageActions.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:478, 1102, 1104, 1105, 1106 |
| `msg-actions-track` | MessageActions.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1101 |
| `msg-avatar` | ActivityPage.tsx, AgentForm.tsx, MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:482, 665, 713, 878, 903 |
| `msg-body` | ApprovalCard.tsx, MessageRow.tsx, PlanCard.tsx, SummaryPanel.tsx, TaskDetail.tsx, Viewer.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:484, 485, 486, 487, 488, 489, 490, 999 |
| `msg-image` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1156 |
| `msg-images` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:523, 526, 527 |
| `msg-row` | ApprovalCard.tsx, MessageRow.tsx, Skeleton.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 397, 477, 478, 479, 480, 481, 660 |
| `msg-time` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:483 |
| `msg-wrap` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:478, 1097, 1104 |
| `new-agent-tab` | NewAgentPage.tsx, SettingsModal.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | index.css:140, 141, 142, 143, 148; theme.css:302, 334, 343, 344, 582 |
| `new-agent-tabs` | NewAgentPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | index.css:139, 147 |
| `new-channel-ws` | NewChannelModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:156 |
| `notify-banner` | LaptopBanners.tsx, NotificationBanner.tsx | Reuse existing shared primitive and style tokens | theme.css:369, 392, 958, 959, 960 |
| `on-frame` | Rail.tsx, Sidebar.tsx, TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:453, 454 |
| `opt` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:815 |
| `pack-desc` | TeamModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:263 |
| `pack-list` | TeamModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:260, 261, 262, 263 |
| `pager` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:891 |
| `pager-gap` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:898 |
| `pager-num` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 314, 394, 895, 896, 897 |
| `pager-pages` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:893, 894 |
| `pager-range` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:892 |
| `pill` | AgentPage.tsx, AgentsPage.tsx, CleanupCard.tsx, EditAgentPage.tsx, HomePage.tsx, LimitsForm.tsx, MembersModal.tsx, MessageActions.tsx, MessagePane.tsx, MessageRow.tsx, NewAgentPage.tsx, NewChannelModal.tsx, PlanCard.tsx, QuestionCard.tsx, SkillsField.tsx, TaskBits.tsx, TaskBoard.tsx, TeamModal.tsx, WorkspaceSettingsModal.tsx | Merge as Pill or status indicator variant | index.css:189, 197, 214, 325; theme.css:302, 1050, 1051, 1052, 1053, 1054, 1055, 1056, 1057, 1058, 1059, 1060, 1061, 1062, 1064, 1065, 1066, 1067, 1068, 1069 |
| `plan-actions` | PlanCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1006, 1007, 1011 |
| `plan-body` | PlanCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1004, 1005, 1008, 1009 |
| `plan-card` | PlanCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1012 |
| `plan-change` | PlanCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1010, 1011 |
| `portrait-busy` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:117, 118 |
| `portrait-error` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:119 |
| `portrait-face` | Avatar.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:715, 719 |
| `portrait-frame` | AgentPage.tsx, HomePage.tsx, PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:90, 91, 92, 93, 290, 291, 293, 295 |
| `portrait-grid` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:122 |
| `portrait-nav` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:95, 96, 97 |
| `portrait-none` | AgentPage.tsx, PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:91, 94 |
| `portrait-none-img` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:110, 111, 116 |
| `portrait-option` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:123, 124, 125, 127, 128 |
| `portrait-option-check` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:128 |
| `portrait-option-label` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:126 |
| `portrait-panel` | AgentPage.tsx, PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:89, 132 |
| `portrait-shine` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:113, 116 |
| `portrait-swap` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:353 |
| `portrait-tool` | PortraitPanel.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:100, 102, 103, 104, 105, 106; theme.css:302 |
| `portrait-tool-circle` | PortraitPanel.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:101, 103, 105; theme.css:302 |
| `portrait-tools` | PortraitPanel.tsx | Merge into shared button variant; preserve dedicated state CSS | index.css:99 |
| `profile-actions` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:421, 422 |
| `profile-avatar` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:416, 417, 454 |
| `profile-body` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:423 |
| `profile-card` | AgentPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:426 |
| `profile-card-head` | AgentPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:427 |
| `profile-card-title` | AgentPage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:428, 430 |
| `profile-desc` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:419 |
| `profile-hero` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:415, 458 |
| `profile-inner` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:414, 457 |
| `profile-list` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:437, 438, 439, 441 |
| `profile-list-group` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:440, 441 |
| `profile-main` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:424 |
| `profile-name` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:418 |
| `profile-side` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:425, 453 |
| `profile-stat` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:432, 433, 460 |
| `profile-stat-label` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:434 |
| `profile-stat-row` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:431, 459 |
| `profile-stat-sub` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:436 |
| `profile-stat-value` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:435 |
| `profile-stats` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:429, 430 |
| `profile-tags` | AgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:420 |
| `prompt-field` | PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:120 |
| `provider-badge` | Avatar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:919 |
| `provider-logo` | ProviderLogo.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:920, 921 |
| `q-pinned` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:371, 392, 1001, 1002, 1003 |
| `q-summary` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:999, 1000 |
| `qc` | PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:965, 1002 |
| `qc-check` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:986 |
| `qc-compact` | PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:995, 996, 997 |
| `qc-decide` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:992, 993 |
| `qc-desc` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:985 |
| `qc-head` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:968 |
| `qc-hints` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:991, 1003 |
| `qc-icon-btn` | QuestionCard.tsx | Merge into shared button variant; preserve dedicated state CSS | theme.css:302, 314, 394, 972, 973 |
| `qc-key` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:981, 982 |
| `qc-kicker` | PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:969 |
| `qc-label` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:984 |
| `qc-list` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:974 |
| `qc-meta` | MessageRow.tsx, PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:998, 1012, 1074 |
| `qc-note` | PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:994, 996 |
| `qc-other` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:987, 988, 989, 990 |
| `qc-pager` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:971 |
| `qc-row` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 975, 976, 977, 978, 979, 980, 982 |
| `qc-text` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:983 |
| `qc-title` | QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:970 |
| `qc-top` | PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:966, 967 |
| `queue-name` | QueueStrip.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1019 |
| `queue-names` | QueueStrip.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1018 |
| `queue-stop` | QueueStrip.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1020, 1021 |
| `queue-strip` | QueueStrip.tsx, SwitchNotice.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:371, 392, 1013, 1014, 1015 |
| `quiet` | AgentPage.tsx, HomePage.tsx, MentionPopover.tsx, MessagePane.tsx, MessageRow.tsx, PlanCard.tsx, QuestionCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1092 |
| `rail-badge` | Rail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:336, 374, 392, 833 |
| `rail-icon` | Rail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 317, 318, 335, 336, 394, 402, 403, 404 |
| `rail-item` | Rail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 317, 318, 399, 400, 401, 402, 403, 404, 832 |
| `rail-me` | Rail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 320, 321, 394, 876, 877, 878 |
| `route-chip` | MessageRow.tsx | Merge as Pill or status indicator variant | theme.css:693 |
| `rows` | DetailsModal.tsx, EditAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:71, 73 |
| `sb-badge` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:374, 392, 836 |
| `sb-chevron` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:337, 338, 396 |
| `sb-count` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:466 |
| `sb-head` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:419, 420 |
| `sb-head-action` | WorkspaceSwitcher.tsx | Merge into shared button variant; preserve dedicated state CSS | theme.css:302, 314, 394, 424, 425, 427, 428 |
| `sb-hint` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:375 |
| `sb-hint-btn` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:376, 377, 378; theme.css:302, 314, 394 |
| `sb-item` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:380; theme.css:302, 463, 464, 465, 468, 469, 834, 835, 1118, 1120 |
| `sb-live` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:467, 468 |
| `sb-resizer` | App.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 923, 924 |
| `sb-row` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:349, 1107, 1114, 1116, 1117, 1119, 1120 |
| `sb-section` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 470, 471, 474 |
| `sb-section-action` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 475, 476 |
| `sb-section-actions` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 349, 473, 474 |
| `sb-section-toggle` | Sidebar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:472 |
| `search-field` | AgentsPage.tsx, MembersModal.tsx, NewAgentPage.tsx, NewChannelModal.tsx | Merge as shared field variant or keep shared Select | index.css:150, 151, 152, 154; theme.css:302 |
| `search-hit` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 686, 687, 688 |
| `search-icon` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:677 |
| `search-input` | TopBar.tsx | Merge as shared field variant or keep shared Select | theme.css:302, 679, 680, 681, 682, 683, 684 |
| `search-pop` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:366, 392, 454, 685 |
| `search-wrap` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:676, 678 |
| `seg` | AgentForm.tsx, HomePage.tsx, ModeSwitch.tsx, NewChannelModal.tsx, PortraitPanel.tsx, Viewer.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:302, 314, 394, 752, 753, 754, 755, 756, 758, 759, 760, 761, 762, 763, 764, 765, 766, 767, 921 |
| `select-chevron` | Select.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:634 |
| `select-field` | Select.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:633, 634 |
| `send-btn` | Composer.tsx | Merge into shared button variant; preserve dedicated state CSS | theme.css:302, 314, 394, 534, 552, 553, 554 |
| `settings-body` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:580 |
| `settings-control` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:593, 614 |
| `settings-count` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:583, 585 |
| `settings-dot` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:584, 586 |
| `settings-error` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:609 |
| `settings-group` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:589, 590, 613 |
| `settings-help` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:592 |
| `settings-label` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:591 |
| `settings-list` | WorkspaceSettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:616 |
| `settings-modal` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:579 |
| `settings-name` | AccountSettingsModal.tsx, WorkspaceSettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:621, 622, 623 |
| `settings-nav` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:581, 582, 585, 586 |
| `settings-pane` | SettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:353, 587, 588, 611, 612, 613, 614 |
| `settings-row` | WorkspaceSettingsModal.tsx | Reuse existing shared primitive and style tokens | theme.css:617, 618, 619, 620 |
| `skel` | Skeleton.tsx | Reuse existing shared primitive and style tokens | theme.css:327, 328, 329, 330, 332, 391 |
| `skel-group` | Skeleton.tsx | Reuse existing shared primitive and style tokens | theme.css:356 |
| `skel-row` | Skeleton.tsx | Reuse existing shared primitive and style tokens | theme.css:357 |
| `skel-stack` | Skeleton.tsx | Reuse existing shared primitive and style tokens | theme.css:358 |
| `skill-desc` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:738 |
| `skill-empty` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:741 |
| `skill-empty-icon` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:742 |
| `skill-list` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:734, 743 |
| `skill-name` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:737 |
| `skill-row` | SkillsField.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:735, 736 |
| `spinner` | CodexSetupModal.tsx, PortraitPanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:129, 131, 410 |
| `status-dot` | HomePage.tsx, TaskBoard.tsx, TaskList.tsx | Merge as Pill or status indicator variant | theme.css:807, 808, 809 |
| `summary-divider` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1150 |
| `summary-label` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 1152, 1153 |
| `summary-line` | MessagePane.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1151 |
| `switch-notice` | SwitchNotice.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1017 |
| `tab` | DetailsModal.tsx, EditAgentPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:302, 334, 346, 645, 646 |
| `tab-mark` | TabMark.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:339, 340, 341, 342, 345, 346 |
| `task-board` | TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:783, 786, 789 |
| `task-brief` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:938 |
| `task-card` | TaskBoard.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:302, 316, 347, 349, 394, 799, 800, 801, 802, 803, 1121, 1122, 1123 |
| `task-card-title` | TaskBoard.tsx | Reuse shared Card framing; feature layout/content can stay local | theme.css:804 |
| `task-check` | TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1214, 1215 |
| `task-col` | TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 791, 792, 793, 794, 795, 796 |
| `task-col-body` | TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:798 |
| `task-col-head` | TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:797 |
| `task-desc` | TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:826, 827 |
| `task-desc-empty` | TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 828, 829 |
| `task-detail` | TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:821 |
| `task-empty` | TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:806 |
| `task-err-dot` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:937 |
| `task-face` | TaskBits.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:811, 931 |
| `task-face-empty` | — | Check compound or generated usage before deletion | theme.css:812 |
| `task-fields` | TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:824, 825 |
| `task-grid` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:814, 815 |
| `task-group-row` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:819 |
| `task-head` | TaskPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:772, 773 |
| `task-link` | ChangesPanel.tsx, MessageRow.tsx, TaskBits.tsx, TaskBoard.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:933, 934 |
| `task-list` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:813, 815 |
| `task-list-head` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:816 |
| `task-main` | TaskPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:781, 782 |
| `task-report` | ChangesPanel.tsx, TaskDetail.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:939 |
| `task-row` | TaskList.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 347, 349, 803, 820, 1124, 1125 |
| `task-stack` | TaskBits.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:929, 930, 931 |
| `task-start-error` | TaskBits.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:935, 936 |
| `task-sub` | TaskPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:774 |
| `task-tab` | TaskPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:302, 334, 342, 345, 776, 777, 778, 779 |
| `task-tabs` | TaskPage.tsx | Merge into Tabs/segment variants; preserve distinct keyboard patterns | theme.css:775 |
| `task-title-input` | TaskDetail.tsx | Merge as shared field variant or keep shared Select | theme.css:302, 822, 823 |
| `task-work` | TaskBits.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:927, 928 |
| `task-working` | TaskBits.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:932 |
| `team-branch` | HomePage.tsx | Merge as Pill or status indicator variant | index.css:331, 332 |
| `team-job` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:329, 330; theme.css:302 |
| `team-jobs` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:328 |
| `team-row` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:324, 327 |
| `team-status-emoji` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:326 |
| `theme-card` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:596 |
| `theme-cards` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:595 |
| `theme-name` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:607, 608 |
| `theme-preview` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:597, 598, 601 |
| `theme-preview-chat` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:600, 604, 605, 606 |
| `theme-preview-side` | AccountSettingsModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:599, 602, 603 |
| `thinking-text` | LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:674, 675 |
| `tip-badge` | TipCard.tsx | Merge as Pill or status indicator variant | index.css:387 |
| `tip-card` | TipCard.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:386, 388; theme.css:371, 392 |
| `tiptap` | — | Check compound or generated usage before deletion | theme.css:506, 507, 508, 509, 510, 511, 512, 513, 514, 515 |
| `tool` | LiveIndicators.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:668 |
| `tool-group` | ToolCallRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:491 |
| `tool-group-head` | ToolCallRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 492, 493, 495 |
| `tool-group-more` | ToolCallRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 494, 495 |
| `tool-note` | ToolCallRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:496, 497 |
| `tool-row` | ToolCallRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:500, 501, 502 |
| `tooltip` | tooltip.tsx | Reuse existing shared primitive and style tokens | theme.css:380, 385, 386, 387, 388, 392 |
| `top-nav` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 314, 394, 912, 914, 915, 916 |
| `top-nav-logo` | TopBar.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:913 |
| `tpl-big` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:220, 225 |
| `tpl-cat` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:167 |
| `tpl-chip` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:227, 228, 229; theme.css:302, 314, 394 |
| `tpl-chips` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:226 |
| `tpl-create` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:222, 225 |
| `tpl-desc` | AgentsPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:168, 169 |
| `tpl-face` | AgentsPage.tsx, TeamModal.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:160, 161, 162, 163, 165 |
| `tpl-grid-lg` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:219 |
| `tpl-grid-sm` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:171, 172 |
| `tpl-members` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:170 |
| `tpl-name` | AgentsPage.tsx, NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:166 |
| `tpl-small` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:174 |
| `tpl-small-body` | NewAgentPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:175 |
| `tpl-sub` | AgentsPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:159 |
| `unread` | ActivityPage.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:865 |
| `update-done` | MessageRow.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:498, 499 |
| `usage-bar` | UsagePanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1129, 1130 |
| `usage-row` | UsagePanel.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:1128 |
| `welcome-body` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:272, 279 |
| `welcome-card` | HomePage.tsx | Reuse shared Card framing; feature layout/content can stay local | index.css:285 |
| `welcome-grid` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:274, 282, 284 |
| `welcome-inner` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:267, 268, 271, 272 |
| `welcome-lead` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:281 |
| `welcome-progress` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:361, 362, 363 |
| `welcome-step` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:365, 366, 368, 370, 372 |
| `welcome-step-mark` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:367, 368 |
| `welcome-step-text` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:371, 372 |
| `welcome-step-title` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:369, 370 |
| `welcome-steps` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:364 |
| `welcome-title` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:280 |
| `wrap-any` | FolderField.tsx, LimitsForm.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:955 |
| `ws-menu` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:366, 367, 392, 429, 430, 432, 433, 434, 435, 436, 437, 438 |
| `ws-menu-check` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:444 |
| `ws-menu-icon` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:445 |
| `ws-menu-item` | Rail.tsx, WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 405, 406, 432, 433, 434, 435, 436, 437, 438, 881, 883, 884, 885 |
| `ws-menu-list` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:431 |
| `ws-menu-logo` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:439, 440, 441 |
| `ws-menu-path` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:443 |
| `ws-menu-sep` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:446 |
| `ws-name` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 322, 421, 422, 427, 428 |
| `ws-stack` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 321, 394, 410, 411, 414, 415, 417, 427, 428 |
| `ws-stack-edge` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 412, 413, 414, 415 |
| `ws-stack-empty` | WorkspaceSwitcher.tsx | Keep feature layout/state; reuse tokens and shared primitives | theme.css:302, 416, 417 |
| `ws-tag` | HomePage.tsx | Keep feature layout/state; reuse tokens and shared primitives | index.css:299, 300, 304, 336 |

## Shared motion and entry document

Motion constants belong in the existing motion groups. Keep unitless keyframes and ordering flags where they express choreography. Reuse duration and easing tokens if a new rule is introduced. The font assets and pre-paint theme script in the entry document stay centralized.

| Location | Source |
| --- | --- |
| motion.ts:6 | `export const DUR = { fast: 0.12, base: 0.18, slow: 0.24 } as const;` |
| motion.ts:7 | `export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;` |
| motion.ts:8 | `export const EASE_IN = [0.4, 0, 1, 1] as const;` |
| motion.ts:13 | `export const spring: Transition = { type: 'spring', stiffness: 500, damping: 40, mass: 1 };` |
| motion.ts:17 | `initial: { opacity: 0 },` |
| motion.ts:18 | `animate: { opacity: 1, transition: t(DUR.base) },` |
| motion.ts:19 | `exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },` |
| motion.ts:24 | `initial: { opacity: 0, scale: 0.96 },` |
| motion.ts:25 | `animate: { opacity: 1, scale: 1, transition: t(DUR.base) },` |
| motion.ts:26 | `exit: { opacity: 0, scale: 0.98, transition: t(DUR.fast, EASE_IN) },` |
| motion.ts:31 | `initial: { opacity: 0, scale: 0.96, y: 8 },` |
| motion.ts:32 | `animate: { opacity: 1, scale: 1, y: 0, transition: t(DUR.slow) },` |
| motion.ts:33 | `exit: { opacity: 0, scale: 0.98, y: 4, transition: t(DUR.fast, EASE_IN) },` |
| motion.ts:38 | `initial: { opacity: 0, y: 6 },` |
| motion.ts:39 | `animate: { opacity: 1, y: 0, transition: t(DUR.slow) },` |
| motion.ts:40 | `exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },` |
| motion.ts:45 | `initial: { x: 24, opacity: 0 },` |
| motion.ts:46 | `animate: { x: 0, opacity: 1, transition: t(DUR.slow) },` |
| motion.ts:47 | `exit: { x: 24, opacity: 0, transition: t(DUR.base, EASE_IN) },` |
| motion.ts:52 | `initial: { opacity: 0, y: 8, scale: 0.98 },` |
| motion.ts:53 | `animate: { opacity: 1, y: 0, scale: 1, transition: t(DUR.base) },` |
| motion.ts:54 | `exit: { opacity: 0, y: 4, transition: t(DUR.base, EASE_IN) },` |
| motion.ts:63 | `const SWIPE = t(0.3, [0.22, 1, 0.36, 1]);` |
| motion.ts:64 | `const SWIPE_OUT = t(0.22, [0.4, 0, 0.6, 1]);` |
| motion.ts:68 | `? (m.dir > 0 ? { x: SWIPE_X, opacity: 0, zIndex: 2 } : { x: 0, opacity: 0, zIndex: 1 })` |
| motion.ts:69 | `: { x: 0, opacity: 0, y: 6, zIndex: 2 }),` |
| motion.ts:70 | `animate: (m: StageMove) => ({ x: 0, y: 0, opacity: 1, transition: m?.kind === 'swipe' ? SWIPE : t(DUR.slow) }),` |
| motion.ts:72 | `? (m.dir > 0 ? { opacity: 0, zIndex: 1, transition: SWIPE_OUT } : { x: SWIPE_X, opacity: 0, zIndex: 2, transition: SWIPE_OUT })` |
| motion.ts:73 | `: { opacity: 0, zIndex: 1, transition: t(DUR.fast, EASE_IN) }),` |
| motion.ts:78 | `export const staggerDelay = (i: number) => (i < STAGGER_CAP ? i * 0.03 : 0);` |
| motion.ts:80 | `initial: { opacity: 0, y: 4 },` |
| motion.ts:81 | `animate: (i: number = 0) => ({ opacity: 1, y: 0, transition: { ...t(DUR.base), delay: staggerDelay(i) } }),` |
| motion.ts:82 | `exit: { opacity: 0, transition: t(DUR.fast, EASE_IN) },` |
| web/index.html:12 | `<link rel="preconnect" href="https://fonts.googleapis.com" />` |
| web/index.html:13 | `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />` |
| web/index.html:14 | `<link href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;0,900;1,400;1,700&display=swap" rel="stylesheet" />` |

Baseline locations are relative to `web/src/` (component filenames live in `components/`). The HTML entry is `web/index.html`.

## Responsive boundaries and runtime style assignments

Keep these boundaries during the migration. They control structural reflow at specific content or viewport widths. Tokens can express breakpoint roles once there is a shared need, with the current values retained.

| Query | Baseline locations | Decision |
| --- | --- | --- |
| Viewport max 560px | theme.css:720, 743 | Keep identity and skill controls reflow |
| Viewport max 600px | theme.css:1189 | Keep lightbox and file-card reflow |
| Viewport max 640px | index.css:144, 172, 234, 268, 360; theme.css:782, 1149 | Keep compact layout rules and reuse the 640px breakpoint role |
| Viewport max 760px | theme.css:871 | Keep Activity layout reflow |
| Viewport max 900px | index.css:81, 132 | Keep editor portrait visibility and sticky action changes |
| Container max 480px, 720px, 900px | theme.css:785, 788, 815 | Keep task board and table responsive thresholds |
| Container max 640px, 820px | index.css:452, 456 | Keep agent profile layout reflow |
| Container max 860px / min 861px | index.css:273, 279, 284, 293 | Keep Home split tied to the pane’s width |

`App.tsx:53, 56` toggles selection during a resize. `menu.tsx:112` positions and hides a temporary clipboard fallback field. Keep these as DOM interaction styles. `tooltip.tsx:238, 241` computes position and the current surface color, so keep those runtime assignments. `Avatar.tsx:13, 75` derives type size from the caller’s avatar size. Keep the data-derived ratio inside the avatar primitive. The fixed placeholder color palette in `Avatar.tsx` is generated identity data and remains the existing design-test exception. `docs/design-directions.html` is a standalone design reference outside the shipped frontend.
