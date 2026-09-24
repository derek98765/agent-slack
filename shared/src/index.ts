// Domain models. These mirror the SQLite rows in server/src/db.ts.

export type Isolation = 'dir' | 'worktree';

export interface Agent {
  id: string;
  name: string;
  slug: string;
  avatar: string; // emoji or short text
  description: string; // one line on what this agent is for; the orchestrator routes by it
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
  orchestratorId: string | null; // a member that routes mention-less messages (groups only)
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

// 'routing' = an orchestrator's assignment lines ("@QA: test it"), rendered compactly.
export type MessageKind = 'chat' | 'routing';

export interface Message {
  id: string;
  conversationId: string;
  sender: Sender;
  agentId: string | null;
  kind: MessageKind;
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

export interface SearchHit { message: Message; conversationTitle: string }

// A tool call waiting for (or answered by) the user. 'always' also saved a rule into the agent's alwaysAllow.
export type ApprovalStatus = 'pending' | 'allowed' | 'always' | 'denied';

export interface Approval {
  id: string;
  conversationId: string;
  agentId: string;
  toolName: string;
  input: unknown;
  status: ApprovalStatus;
  createdAt: string;
  resolvedAt: string | null;
}

// Events broadcast from server to UI over WebSocket.
export type ServerEvent =
  | { type: 'message.created'; message: Message }
  | { type: 'turn.started'; turnId: string; conversationId: string; agentId: string }
  | { type: 'turn.delta'; turnId: string; text: string }
  | { type: 'turn.block'; turnId: string; block: MessageBlock }
  | { type: 'turn.done'; turnId: string; message: Message }
  | { type: 'turn.silent'; turnId: string; conversationId: string } // finished with nothing to show (e.g. the PM said DONE)
  | { type: 'turn.error'; turnId: string; conversationId: string; error: string }
  | { type: 'conversation.cleared'; conversationId: string }
  | { type: 'approval.requested'; approval: Approval }
  | { type: 'approval.resolved'; approval: Approval };
