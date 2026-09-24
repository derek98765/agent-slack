import type { Agent, ConversationWithMembers, Message, SearchHit } from 'shared';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.json() as Promise<T>;
}

export interface AgentBody {
  name?: string; avatar?: string; persona?: string; model?: string | null; workingDir?: string;
  askPatterns?: string[]; disallowedTools?: string[]; maxBudgetUsd?: number | null;
}
const post = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  agents: () => fetch('/api/agents').then((r) => json<Agent[]>(r)),
  createConversation: (b: { title: string; memberIds: string[] }) => post('/api/conversations', 'POST', b).then((r) => json<ConversationWithMembers>(r)),
  deleteConversation: async (id: string) => { const r = await post(`/api/conversations/${id}`, 'DELETE'); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText); },
  search: (q: string) => fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => json<SearchHit[]>(r)),
  createAgent: (b: AgentBody) => post('/api/agents', 'POST', b).then((r) => json<{ agent: Agent; conversation: ConversationWithMembers }>(r)),
  updateAgent: (id: string, b: AgentBody) => post(`/api/agents/${id}`, 'PUT', b).then((r) => json<Agent>(r)),
  clearHistory: async (id: string) => { const r = await post(`/api/conversations/${id}/messages`, 'DELETE'); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText); },
  deleteAgent: async (id: string) => { const r = await post(`/api/agents/${id}`, 'DELETE'); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText); },
  getMemory: (id: string) => fetch(`/api/agents/${id}/memory`).then((r) => json<{ text: string }>(r)),
  putMemory: (id: string, text: string) => post(`/api/agents/${id}/memory`, 'PUT', { text }).then((r) => json<{ text: string }>(r)),
  conversations: () => fetch('/api/conversations').then((r) => json<ConversationWithMembers[]>(r)),
  messages: (id: string) => fetch(`/api/conversations/${id}/messages`).then((r) => json<Message[]>(r)),
  send: (id: string, text: string) =>
    fetch(`/api/conversations/${id}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
    }).then((r) => json<{ message: Message; turnId: string | null }>(r)),
};
