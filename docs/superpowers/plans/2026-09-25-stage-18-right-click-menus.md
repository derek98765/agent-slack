# Stage 18: right-click menus

Goal: Slack-style menus on right-click (or a `⋯` on hover) for agents, channels, messages, images, code, links, task cards, workspaces and activity items.

## Pieces

- `web/src/menu.tsx`: the one menu. A small zustand store holds the open menu; `openMenuAt(e, items)` opens it at the pointer (skipped in text boxes so the browser's menu keeps spell-check and paste), `openMenuUnder(button, items)` under a `⋯`. Items can have submenus, separators, a check mark and a red `danger` style. It stays inside the window; Esc, a click outside, scrolling, resizing or leaving the window closes it; ↑ ↓ → ← Enter work. The action runs after the menu closes, so its `confirm()` isn't covered. `copyText` copies and shows a "Copied" toast.
- `web/src/menus.ts`: one builder per surface (agent, channel, message, image, link, code, tool call, task, workspace, activity item). Only existing store and API actions, plus the new ones below.
- `web/src/composer.ts`: the open composer registers `quote` and `mention` so menus can put text in it.
- `web/src/nav.ts`: `linkTo` / `parseLink` / `followHash` for `#/c/<conversation>/m/<message>`; the hash is handled on load and on `hashchange`, then dropped, and the jump is a normal back / forward place.
- MessageRow has one `onContextMenu` that looks at what was clicked (image, selection, link, code block, `@mention`, else the message); avatars and names open the agent menu; tool rows their own.

## Server

- `POST /api/conversations/:id/unread` `{ messageId? }`: moves the read position to just before that message, or before the latest reply. Emits `conversation.unread` with the new count.
- `POST /api/activity/unread` `{ ids }`: emits `activity.unread`.
- `POST /api/workspaces/:id/reveal`: `open <path>` (xdg-open off macOS).

## Unread on the open conversation

Marking the open conversation unread sets `holdUnread`: replies arriving while it stays open, and a reconnect re-selecting it, don't read it. Selecting another conversation clears the hold; coming back reads it, like Slack. "Mark as read" clears it too.

## Tests

`server/test/stage18.test.ts` (read position moves back, per message, nothing to mark, activity unread) and `web/test/stage18.test.ts` (item cleanup, tool copy items, quoting, links, image names, the hold).
