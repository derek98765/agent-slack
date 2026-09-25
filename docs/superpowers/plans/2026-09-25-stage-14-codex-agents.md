# Codex agents: a second engine beside Claude

## Context
Every agent today is a Claude Code session (`@anthropic-ai/claude-agent-sdk` in `server/src/runner.ts`). Derek wants agents that run on **OpenAI Codex** instead, pick any OpenAI model, and be configured like Claude agents in the same edit modal.

Decisions made while brainstorming:
- **Codex agents run Codex directly.** No Claude model sits in their turns, so there's no extra latency layer. "Claude is the main layer" means the app and the channel **orchestrator (PM) stay Claude**; the PM routes work to Codex agents like any other member.
- **Safety = Codex sandbox per agent.** Codex never pauses for approval. New agents default to **workspace-write, with write access to the repo's shared `.git`** so commits work. A per-agent **Network access** toggle is off by default.
- **Settings stay consistent with Claude agents.** Same form and sections; only the fields that genuinely differ change.
- **Integration: `@openai/codex-sdk`**, pointed at the installed CLI (`/opt/homebrew/bin/codex`, 0.144.1; env `CODEX_BIN` overrides it). It's the same speed as spawning `codex exec` ourselves (about 1s process start per turn either way) and gives typed events, resume, abort and images.

Local facts: Codex is signed in with a **ChatGPT plan**, so there's no per-call dollar cost, only token usage. Models come from `~/.codex/models_cache.json` (entries with `visibility: 'list'`).

## Design

### Agent settings (AGENT.md frontmatter, `shared` `Agent` type)
- `engine: 'claude' | 'codex'` (default `claude`).
- Codex only: `sandbox: 'read-only' | 'workspace-write' | 'danger-full-access'` (default `workspace-write`) and `networkAccess: boolean` (default false).
- `model` is reused: a Claude model for Claude agents, an OpenAI model for Codex agents (empty = the default from `~/.codex/config.toml`).
- Claude-only fields (`askPatterns`, `disallowedTools`, `alwaysAllow`, `maxBudgetUsd`) stay in the file untouched and are ignored for Codex.
- The seeded `pm` agent and any agent that orchestrates a channel can't be switched to Codex.

### Running a turn: new `server/src/codexRunner.ts`
`runCodexTurn(input)` uses the same `RunTurnInput` / `RunTurnResult` contract as `runTurn`:
- `new Codex({ codexPathOverride, config: { developer_instructions } })`, one instance per turn. Don't pass `env`, so the process keeps `HOME` and the ChatGPT login. The persona comes from `buildPersonaAppend` (`server/src/prompt.ts`), with a Codex variant of the "memory" and "your definition" wording.
- Start or resume a thread with:
  - `model` and `sandboxMode`
  - `workingDirectory` = the turn's cwd
  - `skipGitRepoCheck: true` and `approvalPolicy: 'never'`
  - `networkAccessEnabled`
  - `additionalDirectories`: the memory dir, plus the repo's shared `.git` from `git rev-parse --git-common-dir` for worktree commits
- `runStreamed(inputs, { signal })`:
  - text = `buildFirstTurnPrompt` on the first turn, as today
  - attachment lines (`splitAttachments` from `shared`) become `{type:'local_image', path}` inputs
- Map Codex items onto the existing `MessageBlock`s so `ToolCallGroup` renders them unchanged:

  | Codex item | Blocks |
  |---|---|
  | `agent_message` | `text` |
  | `command_execution` | `tool_use` Bash `{command}` on `item.started`; `tool_result` on completion (`exit_code ≠ 0` → error) |
  | `file_change` | `tool_use` Edit `{file_path, changes}` + result, both at completion |
  | `mcp_tool_call` | `tool_use` `mcp__server__tool` |
  | `web_search` | `tool_use` WebSearch `{query}` |
  | `todo_list` | `tool_use` TodoWrite |
  | `reasoning` | skipped |

- Result:
  - `sessionId` = `codex:<thread_id>`
  - `costUsd: null`
  - `usage` = the token counts
  - `turn.failed` and `error` events go into `error`, including rate limits
  - a missing thread sets `sessionNotFound`
  - an abort is caught and reported as stopped
- **AGENT.md guard:** snapshot `data/agents/<id>/AGENT.md` before the turn. After it, restore the frontmatter if Codex changed it (that blocks it raising its own sandbox) and keep body edits.

### Turn coordinator (`server/src/turns.ts`)
- Default `run` dispatches on `input.agent.engine`. Injected fake `run`s in tests are unaffected.
- No `canUseTool` for Codex agents.
- A stored session id whose engine prefix doesn't match the agent's engine is treated as none.
- Cost: when `costUsd` is null, store `cost_usd` null and skip the running-total delta.
- The session-not-found retry uses `result.sessionNotFound`; Claude's existing regex check sets that flag.

### API (`server/src/app.ts`, `server/src/db.ts`)
- `parseAgentBody` validates `engine`, `sandbox` and `networkAccess`.
- On an engine change, `db.resetAgentSessions(agentId)` clears that agent's sessions so the next turn re-reads the conversation history. Today a non-null session means "has already seen the history".
- Orchestrator guards: creating or patching a conversation rejects a Codex `orchestratorId`, and an agent update rejects switching an active orchestrator (or `pm`) to Codex.
- New `GET /api/engines` returns `{ codex: { available, version, authMode, models[] } }`. It runs `codex --version` and `codex login status` with a timeout, reads `models_cache.json`, and caches the result for about 60s.

### Web
- **`AgentForm.tsx`:**
  - Engine segmented control (Claude / Codex) in Identity. Codex is disabled with the reason when unavailable, and for the PM.
  - Permissions section: Claude keeps ask patterns and disallowed tools. Codex shows a Sandbox select with a one-line explanation and a warning on full access, plus the Network access checkbox.
  - Model & budget: Codex gets the model input with a datalist of Codex models and placeholder "Default (~/.codex/config.toml)". It hides "Max $ per turn" and adds a hint that Codex usage is billed to your ChatGPT plan.
- **`NewChannelModal.tsx`, `LimitsForm.tsx`:** Codex agents are left out of the orchestrator dropdown.
- **`AgentPage.tsx`, `MessageRow.tsx`, sidebar:**
  - a small "Codex · <model>" label on the agent page and in the edit modal header
  - no "$0.000" for Codex messages, and the budget label is hidden
  - the page's cost tiles say Codex usage is covered by the ChatGPT plan
  - a channel's cost cap doesn't limit Codex agents, stated beside that field

### Out of scope for v1 (can follow)
- Reasoning-effort per agent.
- A warm long-running `codex app-server` to shave the per-turn process start.
- Routing Codex's own approval requests into the app.
- Showing token totals as a chart.

## Files
- New: `server/src/codexRunner.ts`, `server/test/codexRunner.test.ts`
- Modified:
  - Shared types: `shared/src/index.ts`
  - Server: `server/src/{agents,runner,turns,prompt,db,app,seed,importer}.ts`, `server/scripts/smoke.ts`, `server/package.json` (`@openai/codex-sdk`)
  - Web: `web/src/api.ts`, `web/src/components/{AgentForm,NewChannelModal,LimitsForm,AgentPage,MessageRow}.tsx`
- Reuse:
  - `buildPersonaAppend` / `buildFirstTurnPrompt` (`prompt.ts`)
  - `splitAttachments` (`shared`)
  - the `WorkspaceService.ensureCwd` worktree logic, `ToolCallGroup` rendering, and `useSaver` / `saveGroup` for the form

## Verification
1. **Unit tests** (`npm test`):
   - AGENT.md round-trip and defaults for the new fields
   - `codexRunner` driven by a fake event stream: block mapping, abort, `codex:` resume prefix, error and rate-limit text, frontmatter restore
   - turn dispatch with a null cost
   - app: orchestrator guards, session reset on engine change, `/api/engines` with a fake cache path
2. **Smoke:** `npm run smoke -- codex`, a real two-turn resume check (the pineapple codeword) through `runCodexTurn`.
3. **Manual, in a git workspace:** make a Codex agent (workspace-write) in a channel and ask it to edit a file and **commit on its branch**. Confirm the commit lands and that `main` is untouched. With Network off, confirm `git push` fails with a readable error.
4. **Preview:**
   - The edit modal shows the Engine switch, the Codex model suggestions, and Sandbox and Network. A saved Codex agent's AGENT.md has the right frontmatter.
   - A DM reply streams its Bash and Edit rows as collapsed tool groups.
   - The PM routes a task to the Codex agent in a channel.
   - The agent page shows a Codex label and no dollar figures for it.
