# Stage 11: Agent Settings and Avatars Implementation Plan

**Goal:** Agents get style settings (language, reply length, tone) that shape their conversational replies, image avatars with a colored-initial placeholder as the default, and a redesigned agent form (Identity, Style, Permissions, Model & budget) used for both create and edit.

**Architecture:** The settings are AGENT.md frontmatter keys and become a `# Style` section in the persona append (`prompt.ts`). The section says routing lines (`@Name: task`) and the keywords `SAY:` / `ASK:` / `THEN` / `DONE` keep their fixed format; the text after `SAY:` / `ASK:` follows the style. An uploaded avatar is stored as `data/agents/<id>/avatar.<ext>` and the frontmatter says `avatar: file:avatar.png`; the server serves it at `GET /api/agents/:id/avatar`. One web component, `AgentAvatar`, draws every agent avatar: the image, an emoji, or the placeholder (initial on a color picked from the agent id).

**Tech Stack:** unchanged.

## Global Constraints

- `Agent` gains `language: string | null` (null = same language as the user), `replyLength: 'concise' | 'medium' | 'long'` (default `medium`), `tone: string | null` (a preset id `friendly | professional | blunt | playful | mentor`, custom text, or null = no instruction).
- `avatar` is an emoji/short text, `file:avatar.<png|jpg|webp|gif>` for an uploaded image, or `''` for the placeholder. A file without an `avatar` key reads as the placeholder; existing `avatar: 🤖` stays an emoji. New agents default to the placeholder.
- The API never accepts a `file:` value in `PUT/POST /api/agents` except the agent's current one (only an upload sets it). The avatar route only serves `avatar.<ext>` from the agent's own folder, so a hand-edited `file:../x` serves nothing.
- Switching away from an image (to an emoji or the placeholder) deletes the image file.
- Images: PNG, JPEG, WebP or GIF as a base64 data URL, up to 2 MB; the client crops to a 256px square first (same as the user profile). The decoding is shared with `profile.ts`.
- `<option>` elements can't draw images, so selects show the emoji when there is one and otherwise just the name.

## Review Focus

1. **Frontmatter**: round-trip of the new keys; bad `replyLength` rejected; missing keys default; old files still parse (Task 1 tests).
2. **Prompt**: `# Style` lines for each setting; the routing-format note is present (Task 1 tests).
3. **Avatar routes**: upload → `file:` value + served bytes; a `file:` value in PUT refused; switching to an emoji deletes the file; traversal value serves 404 (Task 2 tests).
4. **UI**: avatars everywhere (sidebar, messages, indicators, members, approval card, mention popover, channel picker, DM header); the form's sections, presets + custom, upload on create and edit (Task 3 manual in the browser).

---

### Task 1: Data model and prompt

**Files:** `shared/src/index.ts`, `server/src/agents.ts`, `server/src/prompt.ts`, tests.

- [ ] `Agent` fields and `ReplyLength`, `TONE_PRESETS`, `LANGUAGE_PRESETS` in shared.
- [ ] parse/serialize the keys; `create()` defaults; missing `avatar` = placeholder.
- [ ] `# Style` section.

### Task 2: REST

**Files:** `server/src/images.ts` (new, shared with `profile.ts`), `server/src/app.ts`, tests.

- [ ] `parseAgentBody` validates `language`, `replyLength`, `tone`, `avatar`.
- [ ] `PUT /api/agents/:id/avatar` `{ dataUrl }` → agent; `GET /api/agents/:id/avatar` → bytes.

### Task 3: Web

**Files:** `web/src/components/Avatar.tsx`, `AgentForm.tsx`, `NewAgentModal.tsx`, `web/src/image.ts` (new, crop helper shared with `ProfileModal.tsx`), every place that printed `agent.avatar`, `api.ts`, `theme.css`, tests.

- [ ] `AgentAvatar` + `placeholderColor(id)` (unit test: stable, from the palette).
- [ ] Form sections; avatar picker (upload, initial, emoji); language / tone selects with a Custom option; reply length as three buttons.
- [ ] Replace raw `avatar` prints.
