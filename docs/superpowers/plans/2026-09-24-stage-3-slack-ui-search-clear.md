# Stage 3: Slack-style UI, Search, Clear Chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the web UI to look and feel like Slack (dark aubergine sidebar with Channels and Direct messages sections, top search bar, flat grouped message rows, Slack-style composer, right-hand Details panel), and ship stage 3's features: message search with jump-to-result and "Clear history" per chat.

**Architecture:** Server gains one route (`DELETE /api/conversations/:id/messages`) and search results carry the conversation title. The web app is restructured into `TopBar`, `Sidebar`, `MessagePane` (+ `MessageRow`), `Composer`, `DetailsPanel` (hosting the existing `AgentForm` and `MemoryEditor`), with a single `theme.css` of Slack-derived tokens. The store gains `search`, `highlightId`, `details` (panel open/closed + tab), `clearHistory`.

**Tech Stack:** unchanged. Font: Lato (Slack's typeface family) via Google Fonts.

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md` (§7 UI, §9 stage 3); user request 2026-09-24: "make it like Slack" with the reference screenshot (sidebar sections, channel header with member count, Details panel with About/Members/Pinned rows, composer with formatting toolbar).

## Global Constraints

- Same runtime constraints as stages 1–2. No new backend concepts.
- Groups do not exist yet (stage 4), but the sidebar must already have a "Channels" section (empty state) so stage 4 only adds rows.
- Clear history deletes the conversation's messages and resets its agent sessions (`claudeSessionId = null`, cost 0). MEMORY.md is untouched. Refused with 409 while a turn is running.
- Visual language: Slack's. Sidebar `#3F0E40`, active item `#1164A3`, hover `rgba(255,255,255,.1)`, sidebar text `#CFC3CF`, main pane white, text `#1D1C1D`, borders `#DDDDDD`, link/accent `#1264A3`, green presence `#2BAC76`. Font Lato, 15px body. Messages are flat rows (no bubbles): 36px rounded-square avatar, bold sender, 12px gray timestamp, consecutive messages from the same sender within 5 minutes collapse into one group.

## Review Focus

1. **Clear history while the agent is mid-turn**: must 409 and change nothing (Task 1 test).
2. **Clear history then send**: the next message must start a brand-new session and re-inject MEMORY.md (Task 1 test asserts session row reset; runner already handles null session).
3. **Search for a term with punctuation or quotes**: must not 500 (existing FTS sanitizer; Task 1 test adds a quote/asterisk case).
4. **Clicking a search result for a different conversation**: must switch conversation, load its messages, and scroll to and highlight the hit (Task 3 store test + manual).
5. **Very long messages and code blocks in the new flat layout**: must wrap and never widen the pane horizontally (Task 2 manual check with a long code block).

---

### Task 1: Clear-history route and richer search results

**Files:**
- Modify: `server/src/db.ts` (add `resetSessions(conversationId)`), `server/src/app.ts`, `shared/src/index.ts` (add `SearchHit` type and `conversation.cleared` event)
- Test: `server/test/app.test.ts`, `server/test/db.test.ts`

**Interfaces:**
- `Db.resetSessions(conversationId: string): void` — sets `claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL` for every session row of that conversation.
- `DELETE /api/conversations/:id/messages` → 204; 404 unknown; 409 busy. Emits `{ type: 'conversation.cleared', conversationId }`.
- `GET /api/search?q=` → `SearchHit[]` where `SearchHit = { message: Message; conversationTitle: string }`.
- `shared`: `export interface SearchHit { message: Message; conversationTitle: string }`; `ServerEvent` union gains `{ type: 'conversation.cleared'; conversationId: string }`.

- [ ] **Step 1: Failing tests**

`server/test/db.test.ts`, inside `describe('sessions')`:
```ts
  it('resetSessions clears session id, cost and last-seen for a conversation', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: 's1', costUsd: 2, lastSeenMessageId: 'm1' });
    db.resetSessions(c.id);
    expect(db.getSession(c.id, a.id)).toMatchObject({ claudeSessionId: null, costUsd: 0, lastSeenMessageId: null });
  });
```

`server/test/app.test.ts`, inside `describe('REST')`:
```ts
  it('clears history: deletes messages, resets sessions, emits conversation.cleared, refuses while busy', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { call, conv, db, agent, events } = setup(async () => { await gate; return { text: 'x', blocks: [{ type: 'text', text: 'x' }], sessionId: 's1', costUsd: 0.2, error: null }; });
    await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'hi' });
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(409);
    release();
    await flush();
    expect(db.getSession(conv.id, agent.id)?.claudeSessionId).toBe('s1');
    expect((await call('DELETE', `/api/conversations/${conv.id}/messages`)).status).toBe(204);
    expect(db.listMessages(conv.id)).toEqual([]);
    expect(db.getSession(conv.id, agent.id)).toMatchObject({ claudeSessionId: null, costUsd: 0 });
    expect(events.at(-1)).toEqual({ type: 'conversation.cleared', conversationId: conv.id });
    expect((await call('DELETE', '/api/conversations/nope/messages')).status).toBe(404);
  });

  it('search returns hits with conversation titles and survives punctuation', async () => {
    const { call, conv, db } = setup();
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'deploy the "widget" service' });
    const hits = await (await call('GET', '/api/search?q=widget')).json();
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ conversationTitle: 'Bot', message: { text: 'deploy the "widget" service' } });
    expect((await call('GET', '/api/search?q=%22*%22')).status).toBe(200);
    expect(await (await call('GET', '/api/search?q=')).json()).toEqual([]);
  });
```

- [ ] **Step 2: Run** `npm test` → FAIL (resetSessions missing; 404/shape mismatch).
- [ ] **Step 3: Implement**

`shared/src/index.ts`: add
```ts
export interface SearchHit { message: Message; conversationTitle: string }
```
and to `ServerEvent`: `| { type: 'conversation.cleared'; conversationId: string }`.

`server/src/db.ts` (sessions section):
```ts
  resetSessions(conversationId: string): void {
    this.sql.prepare('UPDATE agent_sessions SET claude_session_id = NULL, cost_usd = 0, last_seen_message_id = NULL, updated_at = ? WHERE conversation_id = ?')
      .run(now(), conversationId);
  }
```

`server/src/app.ts`:
```ts
  app.delete('/api/conversations/:id/messages', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    if (turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);
    db.deleteMessages(conv.id);
    db.resetSessions(conv.id);
    bus.emit({ type: 'conversation.cleared', conversationId: conv.id });
    return c.body(null, 204);
  });

  app.get('/api/search', (c) => {
    const titles = new Map(db.listConversations().map((cv) => [cv.id, cv.title]));
    return c.json(db.searchMessages(c.req.query('q') ?? '').map((message) => ({ message, conversationTitle: titles.get(message.conversationId) ?? '' })));
  });
```
(replace the old `/api/search` route).

- [ ] **Step 4: Run** `npm test` + `npm run typecheck` → PASS. **Step 5: Commit** `feat(server): clear history route and titled search hits`.

---

### Task 2: Slack-style shell (theme, top bar, sidebar, message pane, composer, details panel)

**Files:**
- Create: `web/src/theme.css`, `web/src/components/TopBar.tsx`, `web/src/components/MessagePane.tsx`, `web/src/components/MessageRow.tsx`, `web/src/components/DetailsPanel.tsx`, `web/src/format.ts`
- Modify: `web/src/index.css`, `web/index.html` (Lato font link, body class), `web/src/App.tsx`, `web/src/components/Sidebar.tsx`, `web/src/components/Composer.tsx`, `web/src/store.ts`
- Delete: `web/src/components/Thread.tsx`, `web/src/components/MessageBubble.tsx`, `web/src/components/AgentPanel.tsx`
- Test: `web/test/format.test.ts` (grouping + time formatting), `web/test/store.test.ts` (details panel state)

**Interfaces:**
- `format.ts`: `formatTime(iso: string): string` ("12:58 PM"), `groupMessages(messages: Message[], liveTurn?: LiveTurn): MessageGroup[]` where `MessageGroup = { key: string; sender: Sender; agentId: string | null; items: { id: string; blocks: MessageBlock[]; createdAt: string; costUsd: number | null; liveText?: string }[] }`. Consecutive messages with the same `sender`+`agentId` within 5 minutes collapse; a system message is always its own group; the live turn is appended as the last item of a matching trailing group or its own group.
- Store: `details: { open: boolean; tab: 'about' | 'memory' }`, `openDetails(tab?)`, `closeDetails()`, `panel`/`openPanel`/`closePanel` kept only for `{ kind: 'new' }` (new-agent modal); edit goes through the details panel.
- Layout: CSS grid `grid-template-rows: 40px 1fr; grid-template-columns: 260px 1fr [details 340px when open]`. Top bar spans all columns.

- [ ] **Step 1: Failing tests**

`web/test/format.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { formatTime, groupMessages } from '../src/format.ts';
import type { Message } from 'shared';

const m = (id: string, sender: Message['sender'], agentId: string | null, minute: number): Message => ({
  id, conversationId: 'c', sender, agentId, text: id, blocks: [{ type: 'text', text: id }], costUsd: null,
  createdAt: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
});

describe('groupMessages', () => {
  it('collapses same-sender messages within 5 minutes, splits on sender change, gap, or system', () => {
    const groups = groupMessages([
      m('u1', 'user', null, 0), m('u2', 'user', null, 3),
      m('a1', 'agent', 'A', 4), m('a2', 'agent', 'A', 12),
      m('s1', 'system', null, 13), m('a3', 'agent', 'A', 13), m('a4', 'agent', 'A', 14),
    ]);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['u1', 'u2'], ['a1'], ['a2'], ['s1'], ['a3', 'a4']]);
  });
  it('appends the live turn to a trailing group from the same agent, else as its own group', () => {
    const live = { turnId: 't', conversationId: 'c', agentId: 'A', blocks: [], liveText: 'typing' };
    expect(groupMessages([m('a1', 'agent', 'A', 0)], live).at(-1)?.items.map((i) => i.id)).toEqual(['a1', 'live:t']);
    expect(groupMessages([m('u1', 'user', null, 0)], live).map((g) => g.items.length)).toEqual([1, 1]);
  });
});

describe('formatTime', () => {
  it('formats as h:mm AM/PM in local time', () => {
    expect(formatTime(new Date(2026, 0, 1, 13, 5).toISOString())).toBe('1:05 PM');
  });
});
```

`web/test/store.test.ts` (append):
```ts
  it('details panel opens on a tab and closes', () => {
    useStore.getState().openDetails('memory');
    expect(useStore.getState().details).toEqual({ open: true, tab: 'memory' });
    useStore.getState().closeDetails();
    expect(useStore.getState().details.open).toBe(false);
  });
```

- [ ] **Step 2: Run** `npm test --workspace=web` → FAIL. **Step 3: Implement**

`web/src/format.ts`:
```ts
import type { Message, MessageBlock, Sender } from 'shared';
import type { LiveTurn } from './store.ts';

export interface GroupItem { id: string; blocks: MessageBlock[]; createdAt: string; costUsd: number | null; liveText?: string }
export interface MessageGroup { key: string; sender: Sender; agentId: string | null; items: GroupItem[] }

const FIVE_MIN = 5 * 60 * 1000;

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function groupMessages(messages: Message[], live?: LiveTurn): MessageGroup[] {
  const groups: MessageGroup[] = [];
  for (const msg of messages) {
    const last = groups.at(-1);
    const item: GroupItem = { id: msg.id, blocks: msg.blocks, createdAt: msg.createdAt, costUsd: msg.costUsd };
    const close = last && last.sender !== 'system' && msg.sender !== 'system' && last.sender === msg.sender && last.agentId === msg.agentId
      && Date.parse(msg.createdAt) - Date.parse(last.items.at(-1)!.createdAt) < FIVE_MIN;
    if (close) last.items.push(item);
    else groups.push({ key: msg.id, sender: msg.sender, agentId: msg.agentId, items: [item] });
  }
  if (live) {
    const item: GroupItem = { id: `live:${live.turnId}`, blocks: live.blocks, createdAt: new Date().toISOString(), costUsd: null, liveText: live.liveText };
    const last = groups.at(-1);
    if (last && last.sender === 'agent' && last.agentId === live.agentId) last.items.push(item);
    else groups.push({ key: `live:${live.turnId}`, sender: 'agent', agentId: live.agentId, items: [item] });
  }
  return groups;
}
```

Store additions:
```ts
  details: { open: boolean; tab: 'about' | 'memory' };
  openDetails: (tab?: 'about' | 'memory') => void;
  closeDetails: () => void;
// impl
  details: { open: false, tab: 'about' },
  openDetails: (tab = 'about') => set({ details: { open: true, tab } }),
  closeDetails: () => set((s) => ({ details: { ...s.details, open: false } })),
```

`web/src/theme.css` (tokens + component classes; Tailwind utilities are still used for layout):
```css
:root {
  --sb-bg: #3F0E40; --sb-bg-hover: rgba(255,255,255,.1); --sb-active: #1164A3; --sb-text: #CFC3CF; --sb-text-strong: #FFFFFF;
  --sb-border: rgba(255,255,255,.12); --top-bg: #350D36; --top-search: rgba(255,255,255,.2);
  --ink: #1D1C1D; --ink-muted: #616061; --line: #DDDDDD; --accent: #1264A3; --accent-hover: #0B4C8C; --green: #2BAC76;
  --code-bg: #F8F8F8; --code-line: #E0E0E0; --hover-row: #F8F8F8; --highlight: #FFF9E0;
}
body { font-family: Lato, "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 15px; color: var(--ink); background: #fff; }
.sb-item { display:flex; align-items:center; gap:8px; padding:0 12px 0 20px; height:28px; border-radius:6px; margin:0 8px; color:var(--sb-text); cursor:pointer; white-space:nowrap; overflow:hidden; }
.sb-item:hover { background: var(--sb-bg-hover); color: var(--sb-text-strong); }
.sb-item.active, .sb-item.active:hover { background: var(--sb-active); color: #fff; }
.sb-section { display:flex; align-items:center; gap:6px; padding:0 12px; height:28px; margin:12px 8px 2px; color:var(--sb-text); font-size:15px; cursor:pointer; border-radius:6px; }
.sb-section:hover { background: var(--sb-bg-hover); color:#fff; }
.msg-row { display:grid; grid-template-columns:36px 1fr; column-gap:8px; padding:8px 20px; }
.msg-row:hover { background: var(--hover-row); }
.msg-row.cont { padding-top:2px; padding-bottom:2px; }
.msg-row.highlight { background: var(--highlight); }
.msg-avatar { width:36px; height:36px; border-radius:6px; display:grid; place-items:center; font-size:22px; background:#F2EFF2; }
.msg-time { color: var(--ink-muted); font-size:12px; margin-left:6px; }
.msg-body { line-height:1.46; overflow-wrap:anywhere; min-width:0; }
.msg-body pre { background: var(--code-bg); border:1px solid var(--code-line); border-radius:6px; padding:8px 12px; font-size:13px; overflow-x:auto; margin:6px 0; }
.msg-body code:not(pre code) { background:#F8F8F8; border:1px solid #E0E0E0; border-radius:3px; padding:1px 4px; font-size:13px; color:#E01E5A; }
.msg-body p { margin: 2px 0; } .msg-body ul { list-style:disc; padding-left:22px; } .msg-body ol { list-style:decimal; padding-left:22px; }
.tool-row { border:1px solid var(--line); border-radius:8px; background:#fff; margin:4px 0; font-size:13px; }
.composer { border:1px solid #8D8D8D; border-radius:8px; margin:0 20px 20px; background:#fff; }
.composer:focus-within { border-color: var(--ink); box-shadow: 0 0 0 1px var(--ink); }
.composer textarea { width:100%; border:0; outline:0; resize:none; padding:10px 12px; font: inherit; }
.composer-bar { display:flex; align-items:center; gap:4px; padding:4px 8px; border-top:1px solid var(--line); color: var(--ink-muted); font-size:13px; }
.icon-btn { width:28px; height:28px; border-radius:4px; display:grid; place-items:center; color:var(--ink-muted); }
.icon-btn:hover { background:#F0F0F0; color:var(--ink); }
.send-btn { margin-left:auto; height:28px; padding:0 10px; border-radius:4px; background:#007A5A; color:#fff; font-weight:700; }
.send-btn:disabled { background:#E8E8E8; color:#A0A0A0; }
.details-row { display:flex; align-items:center; justify-content:space-between; padding:14px 16px; border-top:1px solid var(--line); font-weight:700; }
.field { width:100%; border:1px solid #BBBABB; border-radius:4px; padding:8px 10px; font:inherit; font-size:14px; }
.field:focus { outline:0; border-color: var(--accent); box-shadow:0 0 0 1px var(--accent); }
.btn { height:32px; padding:0 12px; border-radius:4px; font-weight:700; font-size:13px; border:1px solid #BBBABB; background:#fff; }
.btn.primary { background:#007A5A; color:#fff; border-color:#007A5A; } .btn.danger { color:#E01E5A; }
.btn:disabled { opacity:.5; }
@keyframes flash { from { background: #FFE58A; } to { background: var(--highlight); } }
.msg-row.highlight { animation: flash 1.2s ease-out; }
```

`web/index.html`: add `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap" rel="stylesheet">` and set `<body>` with no Tailwind bg classes. `web/src/index.css`: `@import "tailwindcss"; @import "highlight.js/styles/github.css"; @import "./theme.css";` (drop the old `.prose-chat` rules).

Components (exact behavior; implement with Tailwind for layout + the classes above):

- `TopBar.tsx`: 40px, `var(--top-bg)`, centered search input 560px wide (`var(--top-search)` background, white text, placeholder "Search Agent Chat"), left area shows nothing, right area a "?" icon button. The search input and its results dropdown are wired in Task 3; in this task it's a controlled input bound to `store.searchQuery` only.
- `Sidebar.tsx`: `var(--sb-bg)`. Header (height 49px, border-bottom `var(--sb-border)`): workspace name "Agent Chat ▾" bold white + a compose icon button (opens new-agent modal). Then sections: "Channels" (caret, "#" items from `conversations.filter(kind==='group')`; empty → muted "No channels yet"), "Direct messages" (caret, one row per direct conversation: avatar in a 20px rounded square, name, green presence dot when live turn, `active` when selected). Section collapse state is local `useState`. Bottom of the list: "+ Add agent" item opening the new-agent modal.
- `MessagePane.tsx`: header 49px with bold "# title" for groups or "avatar title" for direct, muted subtitle (agent persona first line, truncated), right side: member count "👤 1", an "ⓘ" button toggling `openDetails('about')`. Body scrolls; renders `groupMessages(list, live)` → for each group, first item is a full `MessageRow` (avatar, bold name, time), following items are `MessageRow cont` (no avatar; time shown on hover in the avatar column). System messages render centered muted 13px. Highlighted message id (`store.highlightId`) gets class `highlight` and is scrolled into view when it changes. Empty conversation shows a Slack-style intro block: big avatar, "This is the very beginning of your conversation with **Name**", persona text.
- `MessageRow.tsx`: props `{ group: MessageGroup; item: GroupItem; first: boolean; agent?: Agent; highlighted: boolean }`. Renders blocks via the existing `Blocks` logic (move it here from MessageBubble): text → `ReactMarkdown` (gfm + highlight), tool_use → `ToolCallRow` (restyle with `.tool-row`), liveText → markdown + a blinking caret span. Cost shown as `msg-time` after the timestamp when `costUsd != null` (`$0.018`).
- `Composer.tsx`: `.composer` box; textarea placeholder `Message #name` / `Message Name`; `.composer-bar` with decorative-but-real buttons: **B**, *I*, `</>` that wrap the current selection with `**`, `_`, backticks; then `@` (inserts "@"), and `.send-btn` "Send" (paper-plane text "➤"). Enter sends, Shift+Enter newline. Busy → placeholder "Name is typing…" and disabled send.
- `DetailsPanel.tsx`: 340px, border-left. Header "Details" + subtitle (conversation title) + ✕ (`closeDetails`). Tabs "About | Memory". About: `AgentForm` (unchanged component, restyled with `.field`/`.btn`) followed by two `.details-row`s: "Clear history" (Task 4) and "Delete agent" (danger, same confirm as before). Memory: `MemoryEditor`. For group conversations (none yet) About shows members list only.
- `App.tsx`: grid layout described above; renders `TopBar`, `Sidebar`, `MessagePane`, `DetailsPanel` (only when `details.open`), and a slim `NewAgentModal` (the old `AgentPanel` reduced to create mode only, restyled).

- [ ] **Step 4: Manual check**: run `npm run dev`; compare against the Slack screenshot: aubergine sidebar, sections, blue active row, flat message rows with avatar + bold name + time, grouped consecutive messages, composer with toolbar, Details panel opening from the ⓘ button with About/Memory tabs; send a message containing a long code block and confirm no horizontal scroll of the pane.
- [ ] **Step 5: Tests + typecheck + commit** `feat(web): slack-style shell with details panel`.

---

### Task 3: Search with jump-to-message

**Files:**
- Modify: `web/src/api.ts` (`search(q)`), `web/src/store.ts`, `web/src/components/TopBar.tsx`, `web/src/components/MessagePane.tsx`
- Test: `web/test/store.test.ts`

**Interfaces:**
- Store: `searchQuery: string`, `searchHits: SearchHit[]`, `setSearchQuery(q)` (debounced fetch 200ms; empty query clears hits), `jumpTo(hit: SearchHit): Promise<void>` (selects the conversation, then sets `highlightId = hit.message.id`, clears the query), `highlightId: string | null`.
- API: `api.search(q: string): Promise<SearchHit[]>`.

- [ ] **Step 1: Failing test** (append to `web/test/store.test.ts`; stub `fetch`)
```ts
  it('jumpTo selects the conversation and highlights the message', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return new Response(JSON.stringify(String(url).includes('/messages') ? [] : []), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ searchQuery: 'x', searchHits: [] });
    await useStore.getState().jumpTo({ conversationTitle: 'Bot', message: { id: 'm9', conversationId: 'c9', sender: 'user', agentId: null, text: 'x', blocks: [], costUsd: null, createdAt: '' } });
    expect(useStore.getState().activeId).toBe('c9');
    expect(useStore.getState().highlightId).toBe('m9');
    expect(useStore.getState().searchQuery).toBe('');
    expect(calls.some((u) => u.includes('/api/conversations/c9/messages'))).toBe(true);
  });
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**: store fields above; `setSearchQuery` uses a module-level timer; `TopBar` renders a dropdown under the input when `searchHits.length` (each row: bold conversation title, one-line snippet with the query bolded, time; click → `jumpTo`); `MessagePane` scrolls the highlighted row into view (`scrollIntoView({ block: 'center' })`) via `useEffect` on `highlightId` and clears `highlightId` after 2s.
- [ ] **Step 4: Manual**: search "mango" → hits from Assistant; click → jumps and flashes the row. **Step 5: Commit** `feat(web): search with jump-to-message`.

---

### Task 4: Clear history in the Details panel

**Files:**
- Modify: `web/src/api.ts` (`clearHistory(id)`), `web/src/store.ts` (`clearHistory()` + handle `conversation.cleared`), `web/src/components/DetailsPanel.tsx`
- Test: `web/test/store.test.ts`

- [ ] **Step 1: Failing test**
```ts
  it('conversation.cleared empties that conversation and drops its live turn', () => {
    useStore.setState({ messages: { c1: [msg('m1')] }, liveTurns: { c1: { turnId: 't', conversationId: 'c1', agentId: 'a', blocks: [], liveText: '' } } });
    useStore.getState().handle({ type: 'conversation.cleared', conversationId: 'c1' });
    expect(useStore.getState().messages.c1).toEqual([]);
    expect(useStore.getState().liveTurns.c1).toBeUndefined();
  });
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**: `api.clearHistory = (id) => post(`/api/conversations/${id}/messages`, 'DELETE')` with error surfacing; store `clearHistory` calls it for `activeId` (confirm dialog in the panel: "Clear all messages with Name? The agent starts a fresh session next time. MEMORY.md is kept."); `handle` case `'conversation.cleared'` sets `messages[id] = []` and removes the live turn. DetailsPanel About tab: `.details-row` "Clear history" button.
- [ ] **Step 4: Manual**: clear Assistant's history → pane shows the intro block; send "what's my name?" → agent starts fresh (no memory of earlier chat; MEMORY.md content, if any, is present). **Step 5: Commit** `feat(web): clear history`.

Stage 3 is complete when all tests and typecheck pass and the manual checks in Tasks 2–4 hold.
