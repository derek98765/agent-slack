import type { Agent, Approval, ConversationWithMembers, Message, SearchHit, UserProfile } from 'shared';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json() as Promise<T>;
}

export interface AgentBody {
  name?: string; avatar?: string; description?: string; persona?: string; model?: string | null; workingDir?: string;
  askPatterns?: string[]; disallowedTools?: string[]; maxBudgetUsd?: number | null;
  isolation?: 'dir' | 'worktree'; repoPath?: string | null; branch?: string | null;
}
export type Decision = 'allow' | 'always' | 'deny';
export interface LimitsBody { maxAgentTurns?: number; maxCostUsd?: number | null; orchestratorId?: string | null }
export interface ImportCandidate { file: string; name: string; description: string; model: string | null; imported: boolean }

const post = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const noBody = async (r: Response) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText); };

export const api = {
  agents: () => fetch('/api/agents').then((r) => json<Agent[]>(r)),
  createConversation: (b: { title: string; memberIds: string[]; orchestratorId: string | null }) => post('/api/conversations', 'POST', b).then((r) => json<ConversationWithMembers>(r)),
  updateConversation: (id: string, b: LimitsBody) => post(`/api/conversations/${id}`, 'PUT', b).then((r) => json<ConversationWithMembers>(r)),
  deleteConversation: (id: string) => post(`/api/conversations/${id}`, 'DELETE').then(noBody),
  stop: (id: string) => post(`/api/conversations/${id}/stop`, 'POST').then(noBody),
  approvals: (id: string) => fetch(`/api/conversations/${id}/approvals`).then((r) => json<Approval[]>(r)),
  decide: (approvalId: string, decision: Decision) => post(`/api/approvals/${approvalId}`, 'POST', { decision }).then((r) => json<Approval>(r)),
  search: (q: string) => fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => json<SearchHit[]>(r)),
  createAgent: (b: AgentBody) => post('/api/agents', 'POST', b).then((r) => json<{ agent: Agent; conversation: ConversationWithMembers }>(r)),
  importCandidates: () => fetch('/api/import/agents').then((r) => json<ImportCandidate[]>(r)),
  importAgents: (files: string[], workingDir: string) => post('/api/import/agents', 'POST', { files, workingDir }).then((r) => json<{ created: Agent[]; skipped: string[] }>(r)),
  updateAgent: (id: string, b: AgentBody) => post(`/api/agents/${id}`, 'PUT', b).then((r) => json<Agent>(r)),
  clearHistory: (id: string) => post(`/api/conversations/${id}/messages`, 'DELETE').then(noBody),
  deleteAgent: (id: string) => post(`/api/agents/${id}`, 'DELETE').then(noBody),
  getMemory: (id: string) => fetch(`/api/agents/${id}/memory`).then((r) => json<{ text: string }>(r)),
  putMemory: (id: string, text: string) => post(`/api/agents/${id}/memory`, 'PUT', { text }).then((r) => json<{ text: string }>(r)),
  profile: () => fetch('/api/profile').then((r) => json<UserProfile>(r)),
  updateProfile: (b: { displayName?: string; avatar?: string }) => post('/api/profile', 'PUT', b).then((r) => json<UserProfile>(r)),
  uploadAvatar: (dataUrl: string) => post('/api/profile/avatar', 'PUT', { dataUrl }).then((r) => json<UserProfile>(r)),
  conversations: () => fetch('/api/conversations').then((r) => json<ConversationWithMembers[]>(r)),
  messages: (id: string) => fetch(`/api/conversations/${id}/messages`).then((r) => json<Message[]>(r)),
  send: (id: string, text: string) => post(`/api/conversations/${id}/messages`, 'POST', { text }).then((r) => json<{ message: Message }>(r)),
};
