# Stage 1: Single Agent Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One seeded agent, one direct chat, streaming replies with collapsible tool calls, history persisted in SQLite, and the agent's Claude session resumed across server restarts.

**Architecture:** npm workspace with `shared` (types), `server` (Node + Hono + ws + better-sqlite3) and `web` (React + Vite + Tailwind). Each user message runs one Agent SDK `query()` call that resumes the agent's stored session id; the runner maps SDK messages to a small event vocabulary that is both broadcast over WebSocket and folded into the persisted message. Stages 2–5 get their own plans once this one is verified.

**Tech Stack:** Node 23, TypeScript 5, `@anthropic-ai/claude-agent-sdk` 0.3.x, `hono` + `@hono/node-server`, `ws`, `better-sqlite3`, `vitest`, React 19, Vite 6, Tailwind 4, `zustand`, `react-markdown` + `remark-gfm` + `rehype-highlight`.

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md`

## Global Constraints

- Runs locally, single user, uses the existing `claude` login. No API key handling anywhere.
- Process model is spawn-per-turn with `resume: <session id>` (spec §3.1). No long-lived agent processes.
- SQLite is the display source of truth; never read Claude's `~/.claude/projects` JSONL files.
- `settingSources` is left at the SDK default so agents inherit the whole global Claude Code setup.
- Persona goes in `systemPrompt: { type: 'preset', preset: 'claude_code', append }`, never in a CLAUDE.md inside the working directory.
- `MEMORY.md` lives at `data/agents/<id>/MEMORY.md`, is mounted via `additionalDirectories`, and is injected into the first turn of every new session.
- `data/` is gitignored. Ports: server 3001, Vite 5173.
- Keep files small and single-purpose; a reader should understand each file on its own.

## Review Focus

1. **Server restarted mid-history**: after restart, sending a message must resume the same Claude session (the agent remembers earlier turns). Pinned in Task 4 (`passes resume when a session id exists`) and Task 8 (manual check).
2. **SDK result is an error subtype** (`error_max_turns`, `error_during_execution`): the turn must still finish, persist what was produced, store the session id, and surface the error text in the thread. Pinned in Task 4.
3. **Empty or whitespace-only message**: the API must reject it with 400 and not start a turn. Pinned in Task 5.
4. **A second message while a turn is running in the same conversation**: must be rejected with 409 rather than starting a concurrent turn on the same session. Pinned in Task 5.
5. **Tool result content that is an array of blocks rather than a string**: must be flattened to text for display, not crash the runner. Pinned in Task 4.

---

### Task 1: Workspace scaffold and shared types

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.npmrc`
- Create: `shared/package.json`, `shared/tsconfig.json`, `shared/src/index.ts`
- Create: `server/package.json`, `server/tsconfig.json`, `server/vitest.config.ts`, `server/src/index.ts` (placeholder that only logs)
- Test: `server/test/smoke.test.ts`

**Interfaces:**
- Produces: every type in `shared/src/index.ts` below. Later tasks import them as `import type { Agent } from 'shared'`.

- [ ] **Step 1: Root workspace files**

`package.json`:
```json
{
  "name": "claude-agents-chat-app",
  "private": true,
  "workspaces": ["shared", "server", "web"],
  "scripts": {
    "dev": "npm run dev --workspace=server & npm run dev --workspace=web & wait",
    "dev:server": "npm run dev --workspace=server",
    "dev:web": "npm run dev --workspace=web",
    "test": "npm test --workspace=server",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "smoke": "npm run smoke --workspace=server"
  }
}
```

`tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true
  }
}
```

`.npmrc`:
```
engine-strict=false
```

- [ ] **Step 2: Shared package**

`shared/package.json`:
```json
{
  "name": "shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "scripts": { "typecheck": "tsc --noEmit" }
}
```

`shared/tsconfig.json`:
```json
{ "extends": "../tsconfig.base.json", "compilerOptions": { "noEmit": true }, "include": ["src"] }
```

`shared/src/index.ts`:
```ts
// Domain models. These mirror the SQLite rows in server/src/db.ts.

export type Isolation = 'dir' | 'worktree';

export interface Agent {
  id: string;
  name: string;
  slug: string;
  avatar: string; // emoji or short text
  persona: string; // system prompt append
  model: string | null; // null = SDK default
  workingDir: string; // cwd for 'dir' isolation; the worktree path for 'worktree'
  isolation: Isolation;
  repoPath: string | null; // only for 'worktree'
  branch: string | null; // only for 'worktree'
  disallowedTools: string[];
  askPatterns: string[];
  alwaysAllow: string[];
  maxBudgetUsd: number | null;
  createdAt: string;
  updatedAt: string;
}

export type ConversationKind = 'direct' | 'group';

export interface Conversation {
  id: string;
  kind: ConversationKind;
  title: string;
  maxAgentTurns: number;
  maxCostUsd: number | null;
  createdAt: string;
}

export interface ConversationWithMembers extends Conversation {
  members: Agent[];
}

export type Sender = 'user' | 'agent' | 'system';

export type MessageBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; content: string; isError: boolean };

export interface Message {
  id: string;
  conversationId: string;
  sender: Sender;
  agentId: string | null;
  text: string; // final visible text (markdown)
  blocks: MessageBlock[]; // full ordered trace
  costUsd: number | null;
  createdAt: string;
}

export interface AgentSession {
  conversationId: string;
  agentId: string;
  claudeSessionId: string | null;
  lastSeenMessageId: string | null;
  costUsd: number;
  updatedAt: string;
}

// Events broadcast from server to UI over WebSocket.
export type ServerEvent =
  | { type: 'message.created'; message: Message }
  | { type: 'turn.started'; turnId: string; conversationId: string; agentId: string }
  | { type: 'turn.delta'; turnId: string; text: string }
  | { type: 'turn.block'; turnId: string; block: MessageBlock }
  | { type: 'turn.done'; turnId: string; message: Message }
  | { type: 'turn.error'; turnId: string; conversationId: string; error: string };
```

- [ ] **Step 3: Server package skeleton**

`server/package.json`:
```json
{
  "name": "server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "start": "tsx src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "smoke": "tsx scripts/smoke.ts"
  },
  "dependencies": {
    "@anthropic-ai/claude-agent-sdk": "^0.3.281",
    "@hono/node-server": "^1.14.0",
    "better-sqlite3": "^13.0.3",
    "hono": "^4.7.0",
    "shared": "*",
    "ws": "^8.18.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.13",
    "@types/node": "^22.15.0",
    "@types/ws": "^8.18.0",
    "tsx": "^4.19.0",
    "typescript": "^5.8.0",
    "vitest": "^3.1.0"
  }
}
```

`server/tsconfig.json`:
```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": { "noEmit": true, "types": ["node"], "allowImportingTsExtensions": true },
  "include": ["src", "test", "scripts"]
}
```

`server/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
```

`server/src/index.ts` (placeholder, replaced in Task 6):
```ts
console.log('server placeholder');
```

`server/test/smoke.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type { MessageBlock } from 'shared';

describe('workspace', () => {
  it('resolves shared types', () => {
    const b: MessageBlock = { type: 'text', text: 'hi' };
    expect(b.type).toBe('text');
  });
});
```

- [ ] **Step 4: Install and verify**

Run from repo root:
```bash
npm install
npm test
npm run typecheck
```
Expected: `npm test` prints 1 passed; typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: scaffold workspace with shared types and server skeleton"
```

---

### Task 2: SQLite layer

**Files:**
- Create: `server/src/db.ts`
- Test: `server/test/db.test.ts`

**Interfaces:**
- Produces:
  - `openDb(path: string): Db` (`':memory:'` for tests; creates schema idempotently)
  - `Db` class methods, all synchronous:
    - `createAgent(input: NewAgent): Agent`, `getAgent(id): Agent | null`, `listAgents(): Agent[]`
    - `createConversation(input: { kind: ConversationKind; title: string }): Conversation`
    - `getConversation(id): ConversationWithMembers | null`, `listConversations(): ConversationWithMembers[]`
    - `addMember(conversationId, agentId): void`
    - `insertMessage(input: NewMessage): Message`, `listMessages(conversationId): Message[]`, `deleteMessages(conversationId): void`
    - `getSession(conversationId, agentId): AgentSession | null`
    - `upsertSession(input: { conversationId; agentId; claudeSessionId?: string | null; costUsd?: number; lastSeenMessageId?: string | null }): AgentSession`
    - `searchMessages(q: string, limit?: number): Message[]`
  - `NewAgent = Partial<Omit<Agent,'id'|'createdAt'|'updatedAt'|'slug'>> & { name: string; workingDir: string }`
  - `NewMessage = { conversationId; sender; agentId?: string | null; text; blocks?: MessageBlock[]; costUsd?: number | null }`

- [ ] **Step 1: Write the failing tests**

`server/test/db.test.ts`:
```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../src/db.ts';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

describe('agents', () => {
  it('creates an agent with defaults and a slug', () => {
    const a = db.createAgent({ name: 'Code Reviewer', workingDir: '/tmp/x' });
    expect(a.id).toBeTruthy();
    expect(a.slug).toBe('code-reviewer');
    expect(a.isolation).toBe('dir');
    expect(a.askPatterns).toEqual(['Bash(rm *)', 'Bash(git push *)']);
    expect(db.getAgent(a.id)).toEqual(a);
    expect(db.listAgents()).toHaveLength(1);
  });
});

describe('conversations and members', () => {
  it('creates a direct conversation and lists members', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    db.addMember(c.id, a.id);
    const got = db.getConversation(c.id);
    expect(got?.members.map((m) => m.id)).toEqual([a.id]);
    expect(db.listConversations()).toHaveLength(1);
    expect(c.maxAgentTurns).toBe(4);
  });
});

describe('messages', () => {
  it('inserts and lists messages in order with blocks round-tripped', () => {
    const c = db.createConversation({ kind: 'direct', title: 'x' });
    const m1 = db.insertMessage({ conversationId: c.id, sender: 'user', text: 'hello' });
    const m2 = db.insertMessage({
      conversationId: c.id,
      sender: 'agent',
      agentId: null,
      text: 'hi',
      blocks: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } }],
      costUsd: 0.01,
    });
    const list = db.listMessages(c.id);
    expect(list.map((m) => m.id)).toEqual([m1.id, m2.id]);
    expect(list[1].blocks[0]).toEqual({ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } });
    expect(list[0].blocks).toEqual([{ type: 'text', text: 'hello' }]);
    db.deleteMessages(c.id);
    expect(db.listMessages(c.id)).toEqual([]);
  });

  it('searches message text with FTS', () => {
    const c = db.createConversation({ kind: 'direct', title: 'x' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'the quick brown fox' });
    db.insertMessage({ conversationId: c.id, sender: 'user', text: 'nothing here' });
    expect(db.searchMessages('brown').map((m) => m.text)).toEqual(['the quick brown fox']);
  });
});

describe('sessions', () => {
  it('upserts and accumulates cost', () => {
    const a = db.createAgent({ name: 'A', workingDir: '/tmp/a' });
    const c = db.createConversation({ kind: 'direct', title: 'A' });
    expect(db.getSession(c.id, a.id)).toBeNull();
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: 's1', costUsd: 0.5 });
    const s = db.upsertSession({ conversationId: c.id, agentId: a.id, costUsd: 0.25 });
    expect(s.claudeSessionId).toBe('s1');
    expect(s.costUsd).toBeCloseTo(0.75);
    db.upsertSession({ conversationId: c.id, agentId: a.id, claudeSessionId: null });
    expect(db.getSession(c.id, a.id)?.claudeSessionId).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL, cannot find module `../src/db.ts`.

- [ ] **Step 3: Implement `server/src/db.ts`**

```ts
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type {
  Agent, AgentSession, Conversation, ConversationKind, ConversationWithMembers,
  Message, MessageBlock, Sender,
} from 'shared';

export type NewAgent = Partial<Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'slug'>> & {
  name: string;
  workingDir: string;
};

export interface NewMessage {
  conversationId: string;
  sender: Sender;
  agentId?: string | null;
  text: string;
  blocks?: MessageBlock[];
  costUsd?: number | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL, avatar TEXT NOT NULL,
  persona TEXT NOT NULL, model TEXT, working_dir TEXT NOT NULL, isolation TEXT NOT NULL,
  repo_path TEXT, branch TEXT, disallowed_tools TEXT NOT NULL, ask_patterns TEXT NOT NULL,
  always_allow TEXT NOT NULL, max_budget_usd REAL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
  max_agent_turns INTEGER NOT NULL DEFAULT 4, max_cost_usd REAL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);
CREATE TABLE IF NOT EXISTS agent_sessions (
  conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL, claude_session_id TEXT,
  last_seen_message_id TEXT, cost_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
  PRIMARY KEY (conversation_id, agent_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, seq INTEGER NOT NULL,
  sender TEXT NOT NULL, agent_id TEXT, text TEXT NOT NULL, blocks TEXT NOT NULL,
  cost_usd REAL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conv_seq ON messages(conversation_id, seq);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(text, content='messages', content_rowid='seq');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, text) VALUES (new.seq, new.text);
END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.seq, old.text);
END;
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, resolved_at TEXT
);
`;

const now = () => new Date().toISOString();
export const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';

type AgentRow = {
  id: string; name: string; slug: string; avatar: string; persona: string; model: string | null;
  working_dir: string; isolation: 'dir' | 'worktree'; repo_path: string | null; branch: string | null;
  disallowed_tools: string; ask_patterns: string; always_allow: string; max_budget_usd: number | null;
  created_at: string; updated_at: string;
};
type ConversationRow = {
  id: string; kind: ConversationKind; title: string; max_agent_turns: number;
  max_cost_usd: number | null; created_at: string;
};
type MessageRow = {
  id: string; conversation_id: string; seq: number; sender: Sender; agent_id: string | null;
  text: string; blocks: string; cost_usd: number | null; created_at: string;
};
type SessionRow = {
  conversation_id: string; agent_id: string; claude_session_id: string | null;
  last_seen_message_id: string | null; cost_usd: number; updated_at: string;
};

const agentFromRow = (r: AgentRow): Agent => ({
  id: r.id, name: r.name, slug: r.slug, avatar: r.avatar, persona: r.persona, model: r.model,
  workingDir: r.working_dir, isolation: r.isolation, repoPath: r.repo_path, branch: r.branch,
  disallowedTools: JSON.parse(r.disallowed_tools), askPatterns: JSON.parse(r.ask_patterns),
  alwaysAllow: JSON.parse(r.always_allow), maxBudgetUsd: r.max_budget_usd,
  createdAt: r.created_at, updatedAt: r.updated_at,
});
const conversationFromRow = (r: ConversationRow): Conversation => ({
  id: r.id, kind: r.kind, title: r.title, maxAgentTurns: r.max_agent_turns,
  maxCostUsd: r.max_cost_usd, createdAt: r.created_at,
});
const messageFromRow = (r: MessageRow): Message => ({
  id: r.id, conversationId: r.conversation_id, sender: r.sender, agentId: r.agent_id,
  text: r.text, blocks: JSON.parse(r.blocks), costUsd: r.cost_usd, createdAt: r.created_at,
});
const sessionFromRow = (r: SessionRow): AgentSession => ({
  conversationId: r.conversation_id, agentId: r.agent_id, claudeSessionId: r.claude_session_id,
  lastSeenMessageId: r.last_seen_message_id, costUsd: r.cost_usd, updatedAt: r.updated_at,
});

export class Db {
  constructor(private readonly sql: Database.Database) {
    sql.pragma('journal_mode = WAL');
    sql.exec(SCHEMA);
  }

  close() { this.sql.close(); }

  // ---- agents
  createAgent(input: NewAgent): Agent {
    const id = randomUUID();
    const ts = now();
    this.sql.prepare(`INSERT INTO agents VALUES (@id,@name,@slug,@avatar,@persona,@model,@working_dir,
      @isolation,@repo_path,@branch,@disallowed_tools,@ask_patterns,@always_allow,@max_budget_usd,@created_at,@updated_at)`)
      .run({
        id, name: input.name, slug: slugify(input.name), avatar: input.avatar ?? '🤖',
        persona: input.persona ?? '', model: input.model ?? null, working_dir: input.workingDir,
        isolation: input.isolation ?? 'dir', repo_path: input.repoPath ?? null, branch: input.branch ?? null,
        disallowed_tools: JSON.stringify(input.disallowedTools ?? []),
        ask_patterns: JSON.stringify(input.askPatterns ?? ['Bash(rm *)', 'Bash(git push *)']),
        always_allow: JSON.stringify(input.alwaysAllow ?? []),
        max_budget_usd: input.maxBudgetUsd ?? null, created_at: ts, updated_at: ts,
      });
    return this.getAgent(id)!;
  }
  getAgent(id: string): Agent | null {
    const r = this.sql.prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined;
    return r ? agentFromRow(r) : null;
  }
  listAgents(): Agent[] {
    return (this.sql.prepare('SELECT * FROM agents ORDER BY created_at').all() as AgentRow[]).map(agentFromRow);
  }

  // ---- conversations
  createConversation(input: { kind: ConversationKind; title: string }): Conversation {
    const id = randomUUID();
    this.sql.prepare('INSERT INTO conversations (id, kind, title, created_at) VALUES (?, ?, ?, ?)')
      .run(id, input.kind, input.title, now());
    return conversationFromRow(this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow);
  }
  addMember(conversationId: string, agentId: string): void {
    this.sql.prepare('INSERT OR IGNORE INTO conversation_members VALUES (?, ?)').run(conversationId, agentId);
  }
  private members(conversationId: string): Agent[] {
    return (this.sql.prepare(
      'SELECT a.* FROM agents a JOIN conversation_members m ON m.agent_id = a.id WHERE m.conversation_id = ? ORDER BY a.created_at',
    ).all(conversationId) as AgentRow[]).map(agentFromRow);
  }
  getConversation(id: string): ConversationWithMembers | null {
    const r = this.sql.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow | undefined;
    return r ? { ...conversationFromRow(r), members: this.members(id) } : null;
  }
  listConversations(): ConversationWithMembers[] {
    return (this.sql.prepare('SELECT * FROM conversations ORDER BY created_at').all() as ConversationRow[])
      .map((r) => ({ ...conversationFromRow(r), members: this.members(r.id) }));
  }

  // ---- messages
  insertMessage(input: NewMessage): Message {
    const id = randomUUID();
    const seq = (this.sql.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM messages').get() as { n: number }).n;
    const blocks = input.blocks ?? [{ type: 'text', text: input.text }];
    this.sql.prepare(`INSERT INTO messages (id, conversation_id, seq, sender, agent_id, text, blocks, cost_usd, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, input.conversationId, seq, input.sender, input.agentId ?? null, input.text,
        JSON.stringify(blocks), input.costUsd ?? null, now());
    return messageFromRow(this.sql.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow);
  }
  listMessages(conversationId: string): Message[] {
    return (this.sql.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq').all(conversationId) as MessageRow[])
      .map(messageFromRow);
  }
  deleteMessages(conversationId: string): void {
    this.sql.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversationId);
  }
  searchMessages(q: string, limit = 50): Message[] {
    const safe = q.replace(/["*]/g, ' ').trim();
    if (!safe) return [];
    return (this.sql.prepare(
      `SELECT m.* FROM messages_fts f JOIN messages m ON m.seq = f.rowid WHERE messages_fts MATCH ? ORDER BY m.seq DESC LIMIT ?`,
    ).all(`"${safe}"`, limit) as MessageRow[]).map(messageFromRow);
  }

  // ---- sessions
  getSession(conversationId: string, agentId: string): AgentSession | null {
    const r = this.sql.prepare('SELECT * FROM agent_sessions WHERE conversation_id = ? AND agent_id = ?')
      .get(conversationId, agentId) as SessionRow | undefined;
    return r ? sessionFromRow(r) : null;
  }
  upsertSession(input: {
    conversationId: string; agentId: string; claudeSessionId?: string | null;
    costUsd?: number; lastSeenMessageId?: string | null;
  }): AgentSession {
    const existing = this.getSession(input.conversationId, input.agentId);
    const next: SessionRow = {
      conversation_id: input.conversationId,
      agent_id: input.agentId,
      claude_session_id: input.claudeSessionId === undefined ? (existing?.claudeSessionId ?? null) : input.claudeSessionId,
      last_seen_message_id: input.lastSeenMessageId === undefined ? (existing?.lastSeenMessageId ?? null) : input.lastSeenMessageId,
      cost_usd: (existing?.costUsd ?? 0) + (input.costUsd ?? 0),
      updated_at: now(),
    };
    this.sql.prepare(`INSERT OR REPLACE INTO agent_sessions VALUES (@conversation_id,@agent_id,@claude_session_id,
      @last_seen_message_id,@cost_usd,@updated_at)`).run(next);
    return sessionFromRow(next);
  }
}

export function openDb(path: string): Db {
  return new Db(new Database(path));
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: all db tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/db.ts server/test/db.test.ts
git commit -m "feat(server): sqlite layer with agents, conversations, messages, sessions, fts"
```

---

### Task 3: Prompt building

**Files:**
- Create: `server/src/prompt.ts`
- Test: `server/test/prompt.test.ts`

**Interfaces:**
- Produces:
  - `buildPersonaAppend(agent: Agent, memoryPath: string): string`
  - `buildFirstTurnPrompt(memoryText: string | null, userPrompt: string): string`

- [ ] **Step 1: Write the failing tests**

`server/test/prompt.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { buildFirstTurnPrompt, buildPersonaAppend } from '../src/prompt.ts';
import type { Agent } from 'shared';

const agent: Agent = {
  id: 'a1', name: 'Reviewer', slug: 'reviewer', avatar: '🧐', persona: 'You review code harshly.',
  model: null, workingDir: '/tmp/w', isolation: 'dir', repoPath: null, branch: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
  createdAt: '', updatedAt: '',
};

describe('buildPersonaAppend', () => {
  it('includes name, persona and memory path', () => {
    const s = buildPersonaAppend(agent, '/data/agents/a1/MEMORY.md');
    expect(s).toContain('Reviewer');
    expect(s).toContain('You review code harshly.');
    expect(s).toContain('/data/agents/a1/MEMORY.md');
  });
});

describe('buildFirstTurnPrompt', () => {
  it('prefixes memory when present', () => {
    const s = buildFirstTurnPrompt('- lesson one', 'hello');
    expect(s.indexOf('- lesson one')).toBeLessThan(s.indexOf('hello'));
    expect(s).toContain('MEMORY.md');
  });
  it('returns the user prompt untouched when memory is empty', () => {
    expect(buildFirstTurnPrompt(null, 'hello')).toBe('hello');
    expect(buildFirstTurnPrompt('   ', 'hello')).toBe('hello');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL, cannot find module `../src/prompt.ts`.

- [ ] **Step 3: Implement `server/src/prompt.ts`**

```ts
import type { Agent } from 'shared';

export function buildPersonaAppend(agent: Agent, memoryPath: string): string {
  return [
    `# Identity`,
    `You are "${agent.name}", an agent inside a local messaging app. The user chats with you like a colleague.`,
    ``,
    `# Persona`,
    agent.persona.trim() || '(no specific persona)',
    ``,
    `# Memory`,
    `Your permanent notes live at ${memoryPath}. Read it when you need context.`,
    `When you learn something worth keeping across conversations (a lesson, a preference, a project fact),`,
    `update that file with a short note. Keep it concise; it is a summary, not a log.`,
    ``,
    `# Group chats`,
    `In group chats, messages arrive prefixed with the sender's name in square brackets, like "[Derek]: ...".`,
    `Reply as yourself without a prefix. To address another agent, mention them as @Name.`,
  ].join('\n');
}

export function buildFirstTurnPrompt(memoryText: string | null, userPrompt: string): string {
  const memory = memoryText?.trim();
  if (!memory) return userPrompt;
  return [
    `<memory source="MEMORY.md">`,
    memory,
    `</memory>`,
    ``,
    userPrompt,
  ].join('\n');
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/prompt.ts server/test/prompt.test.ts
git commit -m "feat(server): persona append and first-turn memory prompt"
```

---

### Task 4: Turn runner over the Agent SDK

**Files:**
- Create: `server/src/runner.ts`
- Test: `server/test/runner.test.ts`

**Interfaces:**
- Consumes: `buildPersonaAppend`, `buildFirstTurnPrompt` (Task 3); `Agent`, `MessageBlock` (Task 1).
- Produces:
  ```ts
  export type RunnerEvent = { type: 'delta'; text: string } | { type: 'block'; block: MessageBlock };
  export interface RunTurnInput {
    agent: Agent; prompt: string; sessionId: string | null; memoryDir: string;
    signal?: AbortSignal; onEvent: (e: RunnerEvent) => void;
  }
  export interface RunTurnResult { text: string; blocks: MessageBlock[]; sessionId: string | null; costUsd: number; error: string | null }
  export type QueryFn = typeof import('@anthropic-ai/claude-agent-sdk').query;
  export function runTurn(input: RunTurnInput, deps?: { query: QueryFn }): Promise<RunTurnResult>
  ```

- [ ] **Step 1: Write the failing tests**

`server/test/runner.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTurn, type QueryFn, type RunnerEvent } from '../src/runner.ts';
import type { Agent } from 'shared';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '🤖', persona: 'Be brief.', model: null,
  workingDir: '/tmp/w', isolation: 'dir', repoPath: null, branch: null,
  disallowedTools: ['WebSearch'], askPatterns: [], alwaysAllow: [], maxBudgetUsd: 2,
  createdAt: '', updatedAt: '',
};

// Builds a fake SDK query() that records the options it was called with and yields the given messages.
function fakeQuery(messages: unknown[]) {
  const calls: { prompt: unknown; options: any }[] = [];
  const query = (({ prompt, options }: any) => {
    calls.push({ prompt, options });
    async function* gen() { for (const m of messages) yield m; }
    return gen();
  }) as unknown as QueryFn;
  return { query, calls };
}

const textDelta = (text: string) => ({
  type: 'stream_event', parent_tool_use_id: null, session_id: 's1',
  event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
});
const assistant = (content: unknown[]) => ({
  type: 'assistant', parent_tool_use_id: null, session_id: 's1', message: { role: 'assistant', content },
});
const toolResultUser = (content: unknown) => ({
  type: 'user', parent_tool_use_id: null, session_id: 's1',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content, is_error: false }] },
});
const result = (extra: object = {}) => ({
  type: 'result', subtype: 'success', is_error: false, session_id: 's1', total_cost_usd: 0.12, num_turns: 1, result: 'ok', ...extra,
});

function memDir(contents?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'mem-'));
  if (contents !== undefined) writeFileSync(join(dir, 'MEMORY.md'), contents);
  return dir;
}

describe('runTurn', () => {
  it('streams deltas, collects blocks, and returns text + session + cost', async () => {
    const { query } = fakeQuery([
      textDelta('Hel'), textDelta('lo'),
      assistant([{ type: 'text', text: 'Hello' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } }]),
      toolResultUser('file contents'),
      assistant([{ type: 'text', text: 'Done.' }]),
      result(),
    ]);
    const events: RunnerEvent[] = [];
    const r = await runTurn({ agent, prompt: 'hi', sessionId: null, memoryDir: memDir(), onEvent: (e) => events.push(e) }, { query });
    expect(events.filter((e) => e.type === 'delta').map((e: any) => e.text)).toEqual(['Hel', 'lo']);
    expect(r.blocks).toEqual([
      { type: 'text', text: 'Hello' },
      { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/x' } },
      { type: 'tool_result', toolUseId: 't1', content: 'file contents', isError: false },
      { type: 'text', text: 'Done.' },
    ]);
    expect(r.text).toBe('Hello\n\nDone.');
    expect(r.sessionId).toBe('s1');
    expect(r.costUsd).toBeCloseTo(0.12);
    expect(r.error).toBeNull();
  });

  it('passes resume when a session id exists and does not inject memory', async () => {
    const { query, calls } = fakeQuery([result()]);
    await runTurn({ agent, prompt: 'again', sessionId: 'prev', memoryDir: memDir('- remember me'), onEvent: () => {} }, { query });
    expect(calls[0].options.resume).toBe('prev');
    expect(calls[0].prompt).toBe('again');
  });

  it('injects MEMORY.md into the first turn of a new session and sets core options', async () => {
    const { query, calls } = fakeQuery([result()]);
    const dir = memDir('- remember me');
    await runTurn({ agent, prompt: 'first', sessionId: null, memoryDir: dir, onEvent: () => {} }, { query });
    const o = calls[0].options;
    expect(calls[0].prompt).toContain('- remember me');
    expect(o.resume).toBeUndefined();
    expect(o.cwd).toBe('/tmp/w');
    expect(o.additionalDirectories).toEqual([dir]);
    expect(o.systemPrompt).toMatchObject({ type: 'preset', preset: 'claude_code' });
    expect(o.systemPrompt.append).toContain('Be brief.');
    expect(o.includePartialMessages).toBe(true);
    expect(o.permissionMode).toBe('default');
    expect(o.disallowedTools).toEqual(['WebSearch']);
    expect(o.maxBudgetUsd).toBe(2);
    await expect(o.canUseTool('Bash', {}, {})).resolves.toEqual({ behavior: 'allow' });
  });

  it('flattens array tool results to text', async () => {
    const { query } = fakeQuery([
      assistant([{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]),
      toolResultUser([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]),
      result(),
    ]);
    const r = await runTurn({ agent, prompt: 'x', sessionId: null, memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.blocks[1]).toEqual({ type: 'tool_result', toolUseId: 't1', content: 'a\nb', isError: false });
  });

  it('reports error result subtypes but still returns session and blocks', async () => {
    const { query } = fakeQuery([
      assistant([{ type: 'text', text: 'partial' }]),
      { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's9', total_cost_usd: 0.5, num_turns: 3, errors: ['max turns'] },
    ]);
    const r = await runTurn({ agent, prompt: 'x', sessionId: null, memoryDir: memDir(), onEvent: () => {} }, { query });
    expect(r.sessionId).toBe('s9');
    expect(r.text).toBe('partial');
    expect(r.error).toContain('error_max_turns');
  });

  it('ignores subagent frames (parent_tool_use_id set)', async () => {
    const { query } = fakeQuery([
      { ...textDelta('secret'), parent_tool_use_id: 'sub1' },
      { ...assistant([{ type: 'text', text: 'inner' }]), parent_tool_use_id: 'sub1' },
      assistant([{ type: 'text', text: 'outer' }]),
      result(),
    ]);
    const events: RunnerEvent[] = [];
    const r = await runTurn({ agent, prompt: 'x', sessionId: null, memoryDir: memDir(), onEvent: (e) => events.push(e) }, { query });
    expect(events).toHaveLength(1);
    expect(r.text).toBe('outer');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL, cannot find module `../src/runner.ts`.

- [ ] **Step 3: Implement `server/src/runner.ts`**

```ts
import { query as sdkQuery, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent, MessageBlock } from 'shared';
import { buildFirstTurnPrompt, buildPersonaAppend } from './prompt.ts';

export type QueryFn = typeof sdkQuery;

export type RunnerEvent = { type: 'delta'; text: string } | { type: 'block'; block: MessageBlock };

export interface RunTurnInput {
  agent: Agent;
  prompt: string;
  sessionId: string | null;
  memoryDir: string;
  signal?: AbortSignal;
  onEvent: (e: RunnerEvent) => void;
}

export interface RunTurnResult {
  text: string;
  blocks: MessageBlock[];
  sessionId: string | null;
  costUsd: number;
  error: string | null;
}

export function memoryPath(memoryDir: string): string {
  return join(memoryDir, 'MEMORY.md');
}

function readMemory(memoryDir: string): string | null {
  const p = memoryPath(memoryDir);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
}

function flattenContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : ''))
      .filter(Boolean)
      .join('\n');
  }
  return content == null ? '' : JSON.stringify(content);
}

export function buildOptions(input: RunTurnInput): Options {
  const { agent } = input;
  const abortController = new AbortController();
  input.signal?.addEventListener('abort', () => abortController.abort(), { once: true });
  const options: Options = {
    cwd: agent.workingDir,
    additionalDirectories: [input.memoryDir],
    systemPrompt: { type: 'preset', preset: 'claude_code', append: buildPersonaAppend(agent, memoryPath(input.memoryDir)) },
    includePartialMessages: true,
    permissionMode: 'default',
    disallowedTools: agent.disallowedTools,
    // Stage 1: hands-off. The real policy (ask patterns + approval cards) lands in stage 5.
    canUseTool: async () => ({ behavior: 'allow' as const }),
    abortController,
  };
  if (agent.model) options.model = agent.model;
  if (agent.maxBudgetUsd != null) options.maxBudgetUsd = agent.maxBudgetUsd;
  if (input.sessionId) options.resume = input.sessionId;
  return options;
}

export async function runTurn(input: RunTurnInput, deps: { query: QueryFn } = { query: sdkQuery }): Promise<RunTurnResult> {
  const prompt = input.sessionId ? input.prompt : buildFirstTurnPrompt(readMemory(input.memoryDir), input.prompt);
  const options = buildOptions(input);

  const blocks: MessageBlock[] = [];
  let sessionId: string | null = input.sessionId;
  let costUsd = 0;
  let error: string | null = null;

  const push = (block: MessageBlock) => {
    blocks.push(block);
    input.onEvent({ type: 'block', block });
  };

  for await (const msg of deps.query({ prompt, options }) as AsyncIterable<SDKMessage>) {
    if ('parent_tool_use_id' in msg && msg.parent_tool_use_id) continue; // subagent frames

    switch (msg.type) {
      case 'stream_event': {
        const ev = msg.event as { type: string; delta?: { type: string; text?: string } };
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
          input.onEvent({ type: 'delta', text: ev.delta.text });
        }
        break;
      }
      case 'assistant': {
        for (const c of msg.message.content as Array<Record<string, unknown>>) {
          if (c.type === 'text' && typeof c.text === 'string' && c.text.length) push({ type: 'text', text: c.text });
          else if (c.type === 'tool_use') push({ type: 'tool_use', id: String(c.id), name: String(c.name), input: c.input });
        }
        break;
      }
      case 'user': {
        const content = msg.message.content;
        if (Array.isArray(content)) {
          for (const c of content as Array<Record<string, unknown>>) {
            if (c.type === 'tool_result') {
              push({ type: 'tool_result', toolUseId: String(c.tool_use_id), content: flattenContent(c.content), isError: Boolean(c.is_error) });
            }
          }
        }
        break;
      }
      case 'result': {
        sessionId = msg.session_id;
        costUsd = msg.total_cost_usd;
        if (msg.subtype !== 'success') {
          const details = 'errors' in msg && Array.isArray(msg.errors) ? msg.errors.join('; ') : '';
          error = `${msg.subtype}${details ? `: ${details}` : ''}`;
        }
        break;
      }
      default:
        break;
    }
  }

  const text = blocks.filter((b): b is Extract<MessageBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text).join('\n\n');
  return { text, blocks, sessionId, costUsd, error };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS. If `SDKMessage` narrowing complains under typecheck, run `npm run typecheck` and adjust the casts, keeping the tests unchanged.

- [ ] **Step 5: Commit**

```bash
git add server/src/runner.ts server/test/runner.test.ts
git commit -m "feat(server): turn runner mapping Agent SDK stream to blocks and events"
```

---

### Task 5: Event bus, turn coordinator, and REST app

**Files:**
- Create: `server/src/events.ts`, `server/src/turns.ts`, `server/src/app.ts`
- Test: `server/test/app.test.ts`

**Interfaces:**
- Consumes: `Db` (Task 2), `runTurn`/`RunTurnInput`/`RunTurnResult` (Task 4), `ServerEvent` (Task 1).
- Produces:
  - `EventBus` with `emit(e: ServerEvent)`, `subscribe(fn: (e: ServerEvent) => void): () => void`
  - `TurnCoordinator` with `startTurn(conversationId, agentId, prompt): string` (returns turnId; throws `TurnBusyError` if the conversation already has a running turn) and `isBusy(conversationId): boolean`
  - `createApp(deps: { db: Db; bus: EventBus; turns: TurnCoordinator }): Hono`
  - `dataDir()` helper in `turns.ts`: `agentMemoryDir(agentId): string` under `DATA_DIR` env or `<repo>/data`

- [ ] **Step 1: Write the failing tests**

`server/test/app.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { createApp } from '../src/app.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import type { ServerEvent } from 'shared';

function setup(runImpl?: (i: RunTurnInput) => Promise<RunTurnResult>) {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const agent = db.createAgent({ name: 'Bot', workingDir: '/tmp/w' });
  const conv = db.createConversation({ kind: 'direct', title: 'Bot' });
  db.addMember(conv.id, agent.id);
  const run = runImpl ?? (async (i: RunTurnInput) => {
    i.onEvent({ type: 'delta', text: 'hi' });
    i.onEvent({ type: 'block', block: { type: 'text', text: 'hi' } });
    return { text: 'hi', blocks: [{ type: 'text', text: 'hi' }], sessionId: 'sess-1', costUsd: 0.01, error: null };
  });
  const turns = new TurnCoordinator({ db, bus, run, dataDir: mkdtempSync(join(tmpdir(), 'data-')) });
  const app = createApp({ db, bus, turns });
  return { db, bus, events, agent, conv, app, turns };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('REST', () => {
  it('lists conversations with members and agents', async () => {
    const { app, agent } = setup();
    const res = await app.request('/api/conversations');
    const body = await res.json();
    expect(body[0].members[0].id).toBe(agent.id);
    const agents = await (await app.request('/api/agents')).json();
    expect(agents).toHaveLength(1);
  });

  it('posts a message, runs a turn, persists the reply and session', async () => {
    const { app, conv, db, events, agent } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello' }),
    });
    expect(res.status).toBe(201);
    await flush();
    const msgs = db.listMessages(conv.id);
    expect(msgs.map((m) => [m.sender, m.text])).toEqual([['user', 'hello'], ['agent', 'hi']]);
    expect(db.getSession(conv.id, agent.id)?.claudeSessionId).toBe('sess-1');
    expect(events.map((e) => e.type)).toEqual(['message.created', 'turn.started', 'turn.delta', 'turn.block', 'turn.done']);
    const list = await (await app.request(`/api/conversations/${conv.id}/messages`)).json();
    expect(list).toHaveLength(2);
  });

  it('rejects blank messages with 400', async () => {
    const { app, conv, db } = setup();
    const res = await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }),
    });
    expect(res.status).toBe(400);
    expect(db.listMessages(conv.id)).toEqual([]);
  });

  it('rejects a second message while a turn is running with 409', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { app, conv } = setup(async () => {
      await gate;
      return { text: 'late', blocks: [], sessionId: 's', costUsd: 0, error: null };
    });
    const post = () => app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(409);
    release();
    await flush();
    expect((await post()).status).toBe(201);
  });

  it('persists an error turn as a system message and emits turn.error', async () => {
    const { app, conv, db, events } = setup(async () => ({ text: '', blocks: [], sessionId: 's2', costUsd: 0, error: 'error_max_turns' }));
    await app.request(`/api/conversations/${conv.id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x' }),
    });
    await flush();
    const msgs = db.listMessages(conv.id);
    expect(msgs.at(-1)?.sender).toBe('system');
    expect(msgs.at(-1)?.text).toContain('error_max_turns');
    expect(events.some((e) => e.type === 'turn.error')).toBe(true);
  });

  it('searches messages', async () => {
    const { app, conv, db } = setup();
    db.insertMessage({ conversationId: conv.id, sender: 'user', text: 'purple elephants' });
    const body = await (await app.request('/api/search?q=purple')).json();
    expect(body).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL, cannot find modules `events.ts`, `turns.ts`, `app.ts`.

- [ ] **Step 3: Implement `server/src/events.ts`**

```ts
import type { ServerEvent } from 'shared';

export class EventBus {
  private listeners = new Set<(e: ServerEvent) => void>();
  emit(e: ServerEvent): void {
    for (const l of this.listeners) l(e);
  }
  subscribe(fn: (e: ServerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
```

- [ ] **Step 4: Implement `server/src/turns.ts`**

```ts
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { runTurn, type RunTurnInput, type RunTurnResult } from './runner.ts';

export class TurnBusyError extends Error {
  constructor(conversationId: string) {
    super(`A turn is already running in conversation ${conversationId}`);
  }
}

export type RunFn = (input: RunTurnInput) => Promise<RunTurnResult>;

export interface TurnCoordinatorDeps {
  db: Db;
  bus: EventBus;
  dataDir: string;
  run?: RunFn;
}

export class TurnCoordinator {
  private running = new Map<string, { turnId: string; abort: AbortController }>();
  private readonly run: RunFn;

  constructor(private readonly deps: TurnCoordinatorDeps) {
    this.run = deps.run ?? ((i) => runTurn(i));
  }

  agentMemoryDir(agentId: string): string {
    const dir = join(this.deps.dataDir, 'agents', agentId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  isBusy(conversationId: string): boolean {
    return this.running.has(conversationId);
  }

  stopAll(): void {
    for (const r of this.running.values()) r.abort.abort();
  }

  /** Starts a turn in the background and returns its id immediately. */
  startTurn(conversationId: string, agentId: string, prompt: string): string {
    if (this.running.has(conversationId)) throw new TurnBusyError(conversationId);
    const { db, bus } = this.deps;
    const agent = db.getAgent(agentId);
    if (!agent) throw new Error(`Unknown agent ${agentId}`);
    const turnId = randomUUID();
    const abort = new AbortController();
    this.running.set(conversationId, { turnId, abort });
    bus.emit({ type: 'turn.started', turnId, conversationId, agentId });

    const session = db.getSession(conversationId, agentId);
    void this.run({
      agent,
      prompt,
      sessionId: session?.claudeSessionId ?? null,
      memoryDir: this.agentMemoryDir(agentId),
      signal: abort.signal,
      onEvent: (e) => {
        if (e.type === 'delta') bus.emit({ type: 'turn.delta', turnId, text: e.text });
        else bus.emit({ type: 'turn.block', turnId, block: e.block });
      },
    })
      .then((result) => {
        db.upsertSession({ conversationId, agentId, claudeSessionId: result.sessionId, costUsd: result.costUsd });
        if (result.blocks.length || result.text) {
          const message = db.insertMessage({
            conversationId, sender: 'agent', agentId, text: result.text, blocks: result.blocks, costUsd: result.costUsd,
          });
          bus.emit({ type: 'turn.done', turnId, message });
        }
        if (result.error) this.fail(conversationId, agentId, turnId, result.error);
        else if (!result.blocks.length && !result.text) this.fail(conversationId, agentId, turnId, 'Agent returned no output');
      })
      .catch((err: unknown) => this.fail(conversationId, agentId, turnId, err instanceof Error ? err.message : String(err)))
      .finally(() => this.running.delete(conversationId));

    return turnId;
  }

  private fail(conversationId: string, agentId: string, turnId: string, error: string) {
    const agent = this.deps.db.getAgent(agentId);
    const message = this.deps.db.insertMessage({
      conversationId, sender: 'system', text: `${agent?.name ?? 'Agent'} turn ended with an error: ${error}`,
    });
    this.deps.bus.emit({ type: 'message.created', message });
    this.deps.bus.emit({ type: 'turn.error', turnId, conversationId, error });
  }
}
```

- [ ] **Step 5: Implement `server/src/app.ts`**

```ts
import { Hono } from 'hono';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';
import { TurnBusyError, type TurnCoordinator } from './turns.ts';

export interface AppDeps {
  db: Db;
  bus: EventBus;
  turns: TurnCoordinator;
}

export function createApp({ db, bus, turns }: AppDeps): Hono {
  const app = new Hono();

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.get('/api/agents', (c) => c.json(db.listAgents()));
  app.get('/api/conversations', (c) => c.json(db.listConversations()));

  app.get('/api/conversations/:id/messages', (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    return c.json(db.listMessages(conv.id));
  });

  app.post('/api/conversations/:id/messages', async (c) => {
    const conv = db.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return c.json({ error: 'text is required' }, 400);
    if (turns.isBusy(conv.id)) return c.json({ error: 'a turn is already running' }, 409);

    const message = db.insertMessage({ conversationId: conv.id, sender: 'user', text });
    bus.emit({ type: 'message.created', message });

    // Stage 1: direct chat only. The single member replies.
    const agent = conv.members[0];
    let turnId: string | null = null;
    if (agent) {
      try {
        turnId = turns.startTurn(conv.id, agent.id, text);
      } catch (e) {
        if (e instanceof TurnBusyError) return c.json({ error: e.message }, 409);
        throw e;
      }
    }
    return c.json({ message, turnId }, 201);
  });

  app.get('/api/search', (c) => c.json(db.searchMessages(c.req.query('q') ?? '')));

  return app;
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test`
Expected: PASS (all files).

- [ ] **Step 7: Commit**

```bash
git add server/src/events.ts server/src/turns.ts server/src/app.ts server/test/app.test.ts
git commit -m "feat(server): event bus, turn coordinator, and REST API"
```

---

### Task 6: Server boot, WebSocket, seed, and real SDK smoke test

**Files:**
- Create: `server/src/seed.ts`, `server/src/ws.ts`, `server/scripts/smoke.ts`
- Modify: `server/src/index.ts` (replace placeholder)

**Interfaces:**
- Consumes: `createApp`, `EventBus`, `TurnCoordinator`, `openDb`, `runTurn`.
- Produces: HTTP on `:3001` with REST under `/api` and WebSocket at `/ws` broadcasting every `ServerEvent` as JSON. `ensureSeed(db, dataDir)` creates a default agent "Assistant" (cwd `<dataDir>/workspace`) and its direct conversation when the DB is empty.

- [ ] **Step 1: `server/src/seed.ts`**

```ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';

export function ensureSeed(db: Db, dataDir: string): void {
  if (db.listAgents().length) return;
  const workspace = join(dataDir, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const agent = db.createAgent({
    name: 'Assistant',
    avatar: '✨',
    persona: 'A friendly, concise general-purpose coding assistant.',
    workingDir: workspace,
  });
  const conv = db.createConversation({ kind: 'direct', title: agent.name });
  db.addMember(conv.id, agent.id);
}
```

- [ ] **Step 2: `server/src/ws.ts`**

```ts
import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { EventBus } from './events.ts';

export function attachWebSocket(server: Server, bus: EventBus): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });
  bus.subscribe((event) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) if (client.readyState === client.OPEN) client.send(payload);
  });
  return wss;
}
```

- [ ] **Step 3: `server/src/index.ts`**

```ts
import { serve } from '@hono/node-server';
import { mkdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { EventBus } from './events.ts';
import { ensureSeed } from './seed.ts';
import { TurnCoordinator } from './turns.ts';
import { attachWebSocket } from './ws.ts';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(import.meta.dirname, '..', '..', 'data'));
mkdirSync(DATA_DIR, { recursive: true });

const db = openDb(join(DATA_DIR, 'app.db'));
ensureSeed(db, DATA_DIR);
const bus = new EventBus();
const turns = new TurnCoordinator({ db, bus, dataDir: DATA_DIR });
const app = createApp({ db, bus, turns });

const server = serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`server listening on http://localhost:${info.port}  (data: ${DATA_DIR})`);
}) as unknown as Server;
attachWebSocket(server, bus);

process.on('SIGINT', () => { turns.stopAll(); db.close(); process.exit(0); });
```

- [ ] **Step 4: `server/scripts/smoke.ts` (real SDK, one turn)**

```ts
// Runs one real turn against the Agent SDK using your local claude login. Usage: npm run smoke
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTurn } from '../src/runner.ts';
import type { Agent } from 'shared';

const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
const agent: Agent = {
  id: 'smoke', name: 'Smoke', slug: 'smoke', avatar: '🧪', persona: 'Answer in one short sentence.',
  model: null, workingDir: dir, isolation: 'dir', repoPath: null, branch: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: 0.5, createdAt: '', updatedAt: '',
};

const r1 = await runTurn({
  agent, prompt: 'Say hello and remember the codeword "pineapple".', sessionId: null, memoryDir: dir,
  onEvent: (e) => { if (e.type === 'delta') process.stdout.write(e.text); },
});
console.log('\n--- turn 1', { sessionId: r1.sessionId, cost: r1.costUsd, error: r1.error });

const r2 = await runTurn({
  agent, prompt: 'What was the codeword?', sessionId: r1.sessionId, memoryDir: dir,
  onEvent: (e) => { if (e.type === 'delta') process.stdout.write(e.text); },
});
console.log('\n--- turn 2 (resumed)', { sessionId: r2.sessionId, cost: r2.costUsd, error: r2.error });
if (!/pineapple/i.test(r2.text)) { console.error('FAIL: resumed session did not recall the codeword'); process.exit(1); }
console.log('OK: resume works');
```

- [ ] **Step 5: Run the smoke test and the server**

```bash
npm run smoke
```
Expected: streamed hello, then a second answer containing "pineapple", then `OK: resume works`. This is the real proof that spawn-per-turn plus resume carries memory.

```bash
npm run dev:server
```
In another shell:
```bash
curl -s localhost:3001/api/conversations | head -c 300
```
Expected: JSON with the seeded "Assistant" conversation. Then post a message and watch the server log:
```bash
curl -s -X POST localhost:3001/api/conversations/<id>/messages -H 'content-type: application/json' -d '{"text":"hi"}'
```
Expected: 201 and, a few seconds later, `GET .../messages` shows the agent's reply.

- [ ] **Step 6: Typecheck and commit**

```bash
npm run typecheck
git add server/src server/scripts
git commit -m "feat(server): boot with websocket broadcast, seed agent, and real SDK smoke test"
```

---

### Task 7: Web UI

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/index.css`, `web/src/api.ts`, `web/src/store.ts`, `web/src/App.tsx`, `web/src/components/Sidebar.tsx`, `web/src/components/Thread.tsx`, `web/src/components/MessageBubble.tsx`, `web/src/components/ToolCallRow.tsx`, `web/src/components/Composer.tsx`

**Interfaces:**
- Consumes: REST from Task 5 and WS events from Task 6, types from `shared`.

- [ ] **Step 1: Package and config**

`web/package.json`:
```json
{
  "name": "web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": { "dev": "vite", "build": "tsc --noEmit && vite build", "typecheck": "tsc --noEmit" },
  "dependencies": {
    "react": "^19.1.0",
    "react-dom": "^19.1.0",
    "react-markdown": "^10.1.0",
    "rehype-highlight": "^7.0.2",
    "remark-gfm": "^4.0.1",
    "shared": "*",
    "zustand": "^5.0.4"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.1.0",
    "@types/react": "^19.1.0",
    "@types/react-dom": "^19.1.0",
    "@vitejs/plugin-react": "^4.4.0",
    "tailwindcss": "^4.1.0",
    "typescript": "^5.8.0",
    "vite": "^6.3.0"
  }
}
```

`web/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "lib": ["ES2022", "DOM", "DOM.Iterable"], "module": "ESNext",
    "moduleResolution": "bundler", "jsx": "react-jsx", "strict": true, "skipLibCheck": true,
    "noEmit": true, "allowImportingTsExtensions": true, "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

`web/vite.config.ts`:
```ts
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
      '/ws': { target: 'ws://localhost:3001', ws: true },
    },
  },
});
```

`web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Agent Chat</title>
  </head>
  <body class="bg-neutral-100 text-neutral-900">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`web/src/index.css`:
```css
@import "tailwindcss";
@import "highlight.js/styles/github.css";
.prose-chat pre { @apply rounded-lg bg-neutral-900 text-neutral-100 p-3 overflow-x-auto text-sm my-2; }
.prose-chat code:not(pre code) { @apply bg-neutral-200 rounded px-1 text-sm; }
.prose-chat p { @apply my-1; }
.prose-chat ul { @apply list-disc pl-5 my-1; }
.prose-chat ol { @apply list-decimal pl-5 my-1; }
```

`web/src/main.tsx`:
```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

- [ ] **Step 2: API client and store**

`web/src/api.ts`:
```ts
import type { ConversationWithMembers, Message } from 'shared';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json() as Promise<T>;
}

export const api = {
  conversations: () => fetch('/api/conversations').then((r) => json<ConversationWithMembers[]>(r)),
  messages: (id: string) => fetch(`/api/conversations/${id}/messages`).then((r) => json<Message[]>(r)),
  send: (id: string, text: string) =>
    fetch(`/api/conversations/${id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
    }).then((r) => json<{ message: Message; turnId: string | null }>(r)),
};
```

`web/src/store.ts`:
```ts
import { create } from 'zustand';
import type { ConversationWithMembers, Message, MessageBlock, ServerEvent } from 'shared';
import { api } from './api.ts';

export interface LiveTurn {
  turnId: string;
  conversationId: string;
  agentId: string;
  blocks: MessageBlock[]; // finalized blocks so far
  liveText: string; // streaming text not yet finalized into a block
}

interface State {
  conversations: ConversationWithMembers[];
  activeId: string | null;
  messages: Record<string, Message[]>;
  liveTurns: Record<string, LiveTurn>; // keyed by conversationId
  error: string | null;
  load: () => Promise<void>;
  select: (id: string) => Promise<void>;
  send: (text: string) => Promise<void>;
  handle: (e: ServerEvent) => void;
}

export const useStore = create<State>((set, get) => ({
  conversations: [],
  activeId: null,
  messages: {},
  liveTurns: {},
  error: null,

  load: async () => {
    const conversations = await api.conversations();
    set({ conversations });
    if (!get().activeId && conversations[0]) await get().select(conversations[0].id);
  },

  select: async (id) => {
    set({ activeId: id });
    const messages = await api.messages(id);
    set((s) => ({ messages: { ...s.messages, [id]: messages } }));
  },

  send: async (text) => {
    const id = get().activeId;
    if (!id) return;
    try {
      await api.send(id, text);
      set({ error: null });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
    }
  },

  handle: (e) => {
    set((s) => {
      switch (e.type) {
        case 'message.created': {
          const list = s.messages[e.message.conversationId] ?? [];
          if (list.some((m) => m.id === e.message.id)) return s;
          return { messages: { ...s.messages, [e.message.conversationId]: [...list, e.message] } };
        }
        case 'turn.started':
          return { liveTurns: { ...s.liveTurns, [e.conversationId]: { ...e, blocks: [], liveText: '' } } };
        case 'turn.delta': {
          const t = findTurn(s.liveTurns, e.turnId);
          if (!t) return s;
          return { liveTurns: { ...s.liveTurns, [t.conversationId]: { ...t, liveText: t.liveText + e.text } } };
        }
        case 'turn.block': {
          const t = findTurn(s.liveTurns, e.turnId);
          if (!t) return s;
          const liveText = e.block.type === 'text' ? '' : t.liveText;
          return { liveTurns: { ...s.liveTurns, [t.conversationId]: { ...t, blocks: [...t.blocks, e.block], liveText } } };
        }
        case 'turn.done': {
          const list = s.messages[e.message.conversationId] ?? [];
          const { [e.message.conversationId]: _drop, ...rest } = s.liveTurns;
          return { messages: { ...s.messages, [e.message.conversationId]: [...list, e.message] }, liveTurns: rest };
        }
        case 'turn.error': {
          const { [e.conversationId]: _drop, ...rest } = s.liveTurns;
          return { liveTurns: rest };
        }
        default:
          return s;
      }
    });
  },
}));

function findTurn(turns: Record<string, LiveTurn>, turnId: string): LiveTurn | undefined {
  return Object.values(turns).find((t) => t.turnId === turnId);
}

export function connectWebSocket(): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onmessage = (ev) => useStore.getState().handle(JSON.parse(ev.data) as ServerEvent);
    ws.onclose = () => { if (!closed) setTimeout(open, 1000); };
  };
  open();
  return () => { closed = true; ws?.close(); };
}
```

- [ ] **Step 3: Components**

`web/src/App.tsx`:
```tsx
import { useEffect } from 'react';
import Sidebar from './components/Sidebar.tsx';
import Thread from './components/Thread.tsx';
import { connectWebSocket, useStore } from './store.ts';

export default function App() {
  const load = useStore((s) => s.load);
  useEffect(() => {
    void load();
    return connectWebSocket();
  }, [load]);
  return (
    <div className="h-screen flex">
      <Sidebar />
      <Thread />
    </div>
  );
}
```

`web/src/components/Sidebar.tsx`:
```tsx
import { useStore } from '../store.ts';

export default function Sidebar() {
  const { conversations, activeId, select, liveTurns } = useStore();
  return (
    <aside className="w-64 border-r border-neutral-200 bg-white flex flex-col">
      <div className="px-4 py-3 font-semibold border-b border-neutral-200">Agents</div>
      <ul className="flex-1 overflow-y-auto">
        {conversations.map((c) => (
          <li key={c.id}>
            <button
              onClick={() => void select(c.id)}
              className={`w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-neutral-100 ${activeId === c.id ? 'bg-neutral-100' : ''}`}
            >
              <span className="text-2xl">{c.members[0]?.avatar ?? '💬'}</span>
              <span className="flex-1 truncate">{c.title}</span>
              {liveTurns[c.id] && <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />}
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
```

`web/src/components/ToolCallRow.tsx`:
```tsx
import { useState } from 'react';
import type { MessageBlock } from 'shared';

type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;

function summarize(t: ToolUse): string {
  const i = (t.input ?? {}) as Record<string, unknown>;
  const first = i.command ?? i.file_path ?? i.pattern ?? i.query ?? i.url ?? i.description ?? '';
  return `${t.name}${first ? `  ${String(first).slice(0, 80)}` : ''}`;
}

export default function ToolCallRow({ use, result }: { use: ToolUse; result?: ToolResult }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-1 text-sm border border-neutral-200 rounded-lg bg-neutral-50">
      <button onClick={() => setOpen(!open)} className="w-full text-left px-3 py-1.5 flex items-center gap-2 font-mono">
        <span className="text-neutral-400">{open ? '▾' : '▸'}</span>
        <span className="truncate">{summarize(use)}</span>
        <span className="ml-auto text-xs">{result ? (result.isError ? '❌' : '✓') : '…'}</span>
      </button>
      {open && (
        <div className="px-3 pb-2 space-y-2">
          <pre className="text-xs whitespace-pre-wrap break-all bg-white p-2 rounded border border-neutral-200">{JSON.stringify(use.input, null, 2)}</pre>
          {result && (
            <pre className="text-xs whitespace-pre-wrap break-all bg-white p-2 rounded border border-neutral-200 max-h-64 overflow-auto">{result.content}</pre>
          )}
        </div>
      )}
    </div>
  );
}
```

`web/src/components/MessageBubble.tsx`:
```tsx
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { Agent, MessageBlock, Sender } from 'shared';
import ToolCallRow from './ToolCallRow.tsx';

interface Props {
  sender: Sender;
  agent?: Agent;
  blocks: MessageBlock[];
  liveText?: string;
  costUsd?: number | null;
}

export function Blocks({ blocks, liveText }: { blocks: MessageBlock[]; liveText?: string }) {
  const results = new Map(blocks.filter((b) => b.type === 'tool_result').map((b) => [b.toolUseId, b]));
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'text') return <ReactMarkdown key={i} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>{b.text}</ReactMarkdown>;
        if (b.type === 'tool_use') return <ToolCallRow key={i} use={b} result={results.get(b.id)} />;
        return null;
      })}
      {liveText ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{liveText}</ReactMarkdown> : null}
    </>
  );
}

export default function MessageBubble({ sender, agent, blocks, liveText, costUsd }: Props) {
  if (sender === 'system') {
    return <div className="text-center text-xs text-neutral-500 my-2">{blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ')}</div>;
  }
  const mine = sender === 'user';
  return (
    <div className={`flex gap-2 my-2 ${mine ? 'justify-end' : 'justify-start'}`}>
      {!mine && <div className="text-2xl w-8 text-center shrink-0">{agent?.avatar ?? '🤖'}</div>}
      <div className={`max-w-[75%] rounded-2xl px-4 py-2 prose-chat ${mine ? 'bg-blue-600 text-white' : 'bg-white border border-neutral-200'}`}>
        {!mine && <div className="text-xs font-semibold text-neutral-500 mb-1">{agent?.name ?? 'Agent'}{costUsd != null ? ` · $${costUsd.toFixed(3)}` : ''}</div>}
        <Blocks blocks={blocks} liveText={liveText} />
      </div>
    </div>
  );
}
```

`web/src/components/Composer.tsx`:
```tsx
import { useState } from 'react';
import { useStore } from '../store.ts';

export default function Composer() {
  const [text, setText] = useState('');
  const { send, activeId, liveTurns, error } = useStore();
  const busy = activeId ? Boolean(liveTurns[activeId]) : false;
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    await send(t);
  };
  return (
    <div className="border-t border-neutral-200 bg-white p-3">
      {error && <div className="text-xs text-red-600 mb-1">{error}</div>}
      <div className="flex gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
          placeholder={busy ? 'Agent is replying…' : 'Message (Enter to send, Shift+Enter for newline)'}
          rows={2}
          className="flex-1 resize-none rounded-xl border border-neutral-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button onClick={() => void submit()} disabled={busy || !text.trim()} className="px-4 rounded-xl bg-blue-600 text-white disabled:opacity-40">Send</button>
      </div>
    </div>
  );
}
```

`web/src/components/Thread.tsx`:
```tsx
import { useEffect, useRef } from 'react';
import { useStore } from '../store.ts';
import Composer from './Composer.tsx';
import MessageBubble from './MessageBubble.tsx';

export default function Thread() {
  const { activeId, conversations, messages, liveTurns } = useStore();
  const conv = conversations.find((c) => c.id === activeId);
  const list = activeId ? messages[activeId] ?? [] : [];
  const live = activeId ? liveTurns[activeId] : undefined;
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [list.length, live?.liveText, live?.blocks.length]);

  if (!conv) return <main className="flex-1 grid place-items-center text-neutral-400">Pick a conversation</main>;
  const agentById = new Map(conv.members.map((a) => [a.id, a]));
  return (
    <main className="flex-1 flex flex-col min-w-0">
      <header className="px-4 py-3 border-b border-neutral-200 bg-white font-semibold">{conv.title}</header>
      <div className="flex-1 overflow-y-auto px-4 py-2">
        {list.map((m) => (
          <MessageBubble key={m.id} sender={m.sender} agent={m.agentId ? agentById.get(m.agentId) : undefined} blocks={m.blocks} costUsd={m.costUsd} />
        ))}
        {live && <MessageBubble sender="agent" agent={agentById.get(live.agentId)} blocks={live.blocks} liveText={live.liveText || '…'} />}
        <div ref={bottom} />
      </div>
      <Composer />
    </main>
  );
}
```

- [ ] **Step 4: Install, typecheck, run**

```bash
npm install
npm run typecheck
npm run dev
```
Open http://localhost:5173. Expected: sidebar shows "Assistant"; sending "List the files in your working directory" streams text, shows a collapsed tool row for the `Bash` or `Glob` call that expands to input/output, and ends with a persisted bubble showing the cost. Reloading the page shows the same history.

- [ ] **Step 5: Commit**

```bash
git add web
git commit -m "feat(web): chat UI with streaming bubbles and collapsible tool calls"
```

---

### Task 8: Restart-resume verification and README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Manual resume check**

1. With `npm run dev` running, send: `Remember the codeword "mango".`
2. Stop the dev server (Ctrl-C) and start it again.
3. Send: `What was the codeword?`
Expected: the reply mentions "mango". If it does not, check `data/app.db` `agent_sessions.claude_session_id` is set and that the server log shows no resume error.

- [ ] **Step 2: Write `README.md`**

```markdown
# Agent Chat

A local messaging-style app where each contact is a Claude Code agent (via the Claude Agent SDK, using your existing `claude` login).

## Run

    npm install
    npm run dev        # server on :3001, UI on http://localhost:5173

## Test

    npm test           # unit + API tests (no network)
    npm run smoke      # one real SDK turn + resume check (uses your claude login)
    npm run typecheck

## Layout

- `shared/` types shared by server and web
- `server/` Node + Hono + SQLite. `runner.ts` runs one SDK turn; `turns.ts` coordinates turns per conversation; `app.ts` is the REST API; `ws.ts` broadcasts events.
- `web/` React + Vite UI
- `data/` (gitignored) SQLite db, per-agent `MEMORY.md`, default workspace

Design: `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md`
```

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: README with run, test, and layout"
```

Stage 1 is complete when: `npm test` and `npm run typecheck` pass, `npm run smoke` prints `OK: resume works`, and the manual checks in Task 7 Step 4 and Task 8 Step 1 behave as described.
