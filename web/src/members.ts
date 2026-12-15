import type { Agent, ConversationWithMembers } from 'shared';

/** Agents that can still be added, optionally filtered by name or description. */
export function searchAgents(all: Agent[], conv: ConversationWithMembers, query: string): Agent[] {
  const q = query.trim().toLowerCase();
  const members = new Set(conv.members.map((agent) => agent.id));
  return all.filter((agent) => !agent.admin && !members.has(agent.id) &&
    (!q || agent.name.toLowerCase().includes(q) || (agent.description ?? '').toLowerCase().includes(q)));
}
