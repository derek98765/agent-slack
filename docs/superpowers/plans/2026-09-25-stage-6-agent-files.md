# Stage 6: Agents as Markdown Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An agent is a file, `data/agents/<id>/AGENT.md`: YAML frontmatter for the structured fields, the body as the persona. The SQLite `agents` table goes away (a one-time migration writes the rows out). Your existing Claude Code subagents in `~/.claude/agents/*.md` can be imported because the format is the same convention. An agent may propose edits to its own AGENT.md, gated by an approval card.

**Architecture:** A new `agents.ts` holds `AgentStore` (parse, serialize, create, get, list, update, delete over the folder). `Db` keeps its public agent methods but delegates to the store, so the rest of the server and the tests keep working; conversation members are resolved by id through the store. `index.ts` runs `migrateAgentsTable` on boot. Import lives in `importer.ts` (list candidates, map subagent frontmatter to ours, create). The policy in `permissions.ts` adds a built-in ask rule for file edits to any `AGENT.md`. The web app gets an Import modal and shows the file path in agent details.

**Tech Stack:** unchanged, plus the `yaml` package on the server.

**Spec:** `docs/superpowers/specs/2026-09-24-agent-chat-app-design.md` §4 (data model) is amended: agents live on disk, everything else stays in SQLite.

## Global Constraints

- **File layout:** `data/agents/<id>/AGENT.md` next to the existing `MEMORY.md`. The id stays the folder name (a UUID) so renames never break conversation membership.
- **Format:** frontmatter keys `name, avatar, model, workingDir, isolation, repoPath, branch, askPatterns, disallowedTools, alwaysAllow, maxBudgetUsd, createdAt, updatedAt`; body = persona. `slug` is derived from `name` on load, never stored. Missing optional keys take the same defaults as `createAgent` did.
- **Reads hit the disk every time** (a handful of small files); no cache, so edits made with an editor or by the agent take effect on the next turn.
- **A malformed file is skipped with a console error**, never a crash; `getAgent` returns null for it.
- **Deleting an agent removes AGENT.md only.** MEMORY.md stays on disk, as the UI already promises. A folder without AGENT.md is not an agent.
- **Migration:** on boot, if a legacy `agents` table exists, every row becomes a file (skipping ids that already have one), then the table is dropped. Idempotent.
- **Import** reads `~/.claude/agents/*.md` only (global subagents). Mapping: `name` → name, body → persona (falling back to `description`), `model` → model (`inherit`/blank → null), `disallowedTools` (list or comma string) → disallowedTools. `tools` (an allowlist) and `skills` have no counterpart and are ignored. Every import needs a working directory chosen in the modal; isolation is `dir`.
- **Self-edit gate:** `decide()` returns `ask` for Edit/Write/MultiEdit/NotebookEdit whose path ends in `/AGENT.md`, regardless of the agent's own rules, so a card always appears before an agent changes its definition. (Bash can bypass this; accepted for a local app and listed as a known limitation.)

## Review Focus

1. **Round trip**: every field survives serialize → parse, including empty persona, `null` model/budget, and a persona containing `---` lines (Task 1 test).
2. **Migration idempotence**: running it twice, or with files already present, changes nothing and never duplicates (Task 1 test).
3. **Concurrent writers**: "Always allow" appends a rule while the form saves the persona; each update reads the file fresh and writes only its fields (Task 1 test).
4. **Import of an already-imported agent**: candidates are flagged by name and the POST skips them (Task 2 test).
5. **An agent editing its own AGENT.md** gets an approval card even with no ask patterns configured (Task 3 test).

---

### Task 1: AgentStore, Db delegation, migration

**Files:**
- Create: `server/src/agents.ts`
- Modify: `server/src/db.ts`, `server/src/index.ts`, `server/package.json` (add `yaml`)
- Test: `server/test/agents.test.ts`, `server/test/db.test.ts` (unchanged expectations)

**Interfaces:**
```ts
// agents.ts
export function parseAgentFile(id: string, text: string): Agent            // throws on bad frontmatter
export function serializeAgent(agent: Agent): string
export class AgentStore {
  constructor(dir: string)                                                  // data/agents
  create(input: NewAgent): Agent
  get(id: string): Agent | null
  list(): Agent[]                                                           // sorted by createdAt
  update(id: string, patch: Partial<...>): Agent | null
  delete(id: string): void                                                  // removes AGENT.md only
  path(id: string): string
}
export function migrateAgentsTable(sql: Database.Database, store: AgentStore): number   // rows migrated
// db.ts
openDb(path: string, agentsDir?: string): Db     // omitted → a fresh temp dir (tests)
Db.agents: AgentStore                            // createAgent/getAgent/listAgents/updateAgent delegate; deleteAgent cascades then delegates
```

- [ ] **Step 1: Failing tests** `server/test/agents.test.ts`: round trip; defaults on a minimal file; malformed frontmatter throws / `list()` skips it with a console error; `update` re-reads (write the file by hand between two updates and check both changes survive); `delete` keeps MEMORY.md; migration moves rows, drops the table, and is a no-op the second time.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** `Db`'s `SCHEMA` no longer creates `agents`. `members()` maps ids from `conversation_members` through the store, dropping ids with no file. `deleteAgent` keeps its cascade (sole-member conversations, memberships, sessions, approvals) and then calls `store.delete`.
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): agents live in data/agents/<id>/AGENT.md`.

---

### Task 2: Import from ~/.claude/agents

**Files:**
- Create: `server/src/importer.ts`
- Modify: `server/src/app.ts`
- Test: `server/test/importer.test.ts`, `server/test/app.test.ts`

**Interfaces:**
```ts
export interface ImportCandidate { file: string; name: string; description: string; model: string | null; imported: boolean }
export function listCandidates(dir: string, existing: Agent[]): ImportCandidate[]
export function mapSubagent(text: string): NewAgent-without-workingDir     // the frontmatter mapping above
GET  /api/import/agents                → ImportCandidate[]   (dir from CLAUDE_AGENTS_DIR env, default ~/.claude/agents)
POST /api/import/agents { files: string[]; workingDir: string } → 201 { created: Agent[]; skipped: string[] }; 400 bad dir / unknown file
```

- [ ] **Step 1: Failing tests**: mapping of a realistic subagent file (name, description, model, tools, skills, body); `inherit` model → null; comma-string disallowedTools; candidates flagged `imported` by name; POST creates agents + direct conversations, skips names that exist, rejects a file outside the dir (path traversal) with 400.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** `createApp` deps gain `importDir`.
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): import Claude Code subagents as contacts`.

---

### Task 3: Self-edit gate and prompt line

**Files:**
- Modify: `server/src/permissions.ts` (`decide`), `server/src/prompt.ts`, `server/src/turns.ts` (pass the AGENT.md path into the persona append)
- Test: `server/test/permissions.test.ts`, `server/test/prompt.test.ts`

- [ ] **Step 1: Failing tests**: `decide(agent-with-no-rules, 'Edit', { file_path: '/x/data/agents/abc/AGENT.md' })` → `ask`; `Write` too; `Read` stays `allow`; the persona append mentions AGENT.md and says frontmatter changes need approval.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
- [ ] **Step 4: PASS + typecheck. Step 5: Commit** `feat(server): agents may propose edits to their own AGENT.md behind an approval`.

---

### Task 4: Web: import modal, file path in details

**Files:**
- Create: `web/src/components/ImportAgentsModal.tsx`
- Modify: `web/src/api.ts`, `web/src/store.ts` (`panel` gains `{ kind: 'import' }`), `web/src/components/Sidebar.tsx`, `web/src/components/AgentForm.tsx` (read-only "Defined in …/AGENT.md" line in edit mode), `web/src/App.tsx`
- Test: `web/test/store.test.ts` (panel kind)

- [ ] **Step 1: Failing test** (panel). **Step 2 → 3: Implement.** Sidebar gets "Import from ~/.claude" under Direct messages. Modal: working-directory input (required), checkbox list of candidates with name + description, already-imported ones shown checked-and-disabled with "imported", Import button → `refresh()` + select the first new chat.
- [ ] **Step 4: Manual**: import two of your global agents into a scratch working directory, chat with one, edit its persona by hand in AGENT.md and see the next reply reflect it, then ask it to "add one line to your own persona in AGENT.md" and approve the card.
- [ ] **Step 5: Tests + typecheck + commit** `feat(web): import Claude Code subagents`.

---

### Task 5: Docs

- [ ] `README.md` (agents are files; import), spec §4 amendment note, `TODO.md` (stage 6 done; known limitation: Bash can edit AGENT.md without a card). Commit `docs: stage 6 done`.

Stage 6 is complete when tests and typecheck pass and the Task 4 manual checks hold.
